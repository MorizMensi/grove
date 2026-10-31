import {
  Component, Input, ChangeDetectionStrategy, ChangeDetectorRef, OnChanges, SimpleChanges,
  computed, inject, signal,
} from '@angular/core';
import { NgStyle, NgClass, NgTemplateOutlet, PlatformLocation } from '@angular/common';
import { SafeHtml } from '@angular/platform-browser';
import { DlNode } from 'grovemd-renderer/doclang';
import { DlExtendedValue, normalize } from './dl-normalize';
import { HighlightService, ownString } from './highlight.service';
import { KatexService } from './katex.service';
import { MermaidService, refusesDiagram } from './mermaid.service';
import { isSafeUrl } from 'grovemd-renderer/doclang';
import { DEFAULT_RENDER_CONTEXT, DOC_RENDER_CONTEXT, ResolvedLink } from './resolvers';

/** A bare `#fragment` is the renderer's own: it stays on the current document and never reaches the resolver. */
interface FragmentLink {
  readonly kind: 'fragment';
  readonly href: string;
}

type RenderedLink = ResolvedLink | FragmentLink;

/** A host resolver that throws drops the link or image, never the text around it. */
function attempt<T>(resolve: () => T | null): T | null {
  try {
    return resolve();
  } catch {
    return null;
  }
}

/**
 * Moves focus to a fragment's target, as following the link would set the Tab start point. A target
 * that is not focusable (a heading) gets `tabindex="-1"`: focusable by script, still out of the Tab order.
 */
function focusTarget(target: HTMLElement): void {
  if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  // The smooth scroll above is already under way.
  target.focus({ preventScroll: true });
}

const SAFE_ICON_RE = /^[a-z0-9-]+$/;
const MAX_HIGHLIGHT = 64 * 1024;
const HEX_COLOR_RE = /^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

const FONT_FAMILY_MAP: Record<string, string> = {
  sans: 'sans-serif',
  serif: 'serif',
  mono: 'monospace',
};

@Component({
  selector: 'dl-node',
  standalone: true,
  imports: [NgStyle, NgClass, NgTemplateOutlet],
  templateUrl: './dl-node.component.html',
  styleUrl: './dl-node.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DlNodeComponent implements OnChanges {
  private readonly hlService = inject(HighlightService);
  private readonly katexService = inject(KatexService);
  private readonly mermaidService = inject(MermaidService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly context = inject(DOC_RENDER_CONTEXT, { optional: true }) ?? DEFAULT_RENDER_CONTEXT;
  private readonly location = inject(PlatformLocation);

  private static readonly LANG_DISPLAY: Record<string, string> = {
    ts: 'TypeScript', typescript: 'TypeScript',
    js: 'JavaScript', javascript: 'JavaScript',
    html: 'HTML', xml: 'XML',
    css: 'CSS', scss: 'SCSS',
    json: 'JSON', yaml: 'YAML', yml: 'YAML',
    bash: 'Bash', sh: 'Shell', shell: 'Shell',
    python: 'Python', py: 'Python',
    java: 'Java', sql: 'SQL',
  };

  copied = false;
  mermaidSvg: SafeHtml | null = null;
  /** Why a Mermaid block shows as code: past the document's budget, or refused before Mermaid sees it. */
  diagramNote: string | null = null;

  /** Accepts canonical DlNode or any extended form (string, array, shorthand children). */
  @Input() node!: DlNode | DlExtendedValue;

  /** The canonical node used for rendering, produced by normalize(). */
  canonical!: DlNode;

  /** `canonical` as a signal, so links and images follow the context's docPath and resolvers. */
  private readonly current = signal<DlNode>({});

  /** The node's link after `isSafeUrl` and the host's resolver; null renders plain content. */
  readonly resolvedLink = computed<RenderedLink | null>(() => {
    const raw = this.current().link;
    if (!raw || !isSafeUrl(raw)) return null;
    const href = raw.trim();
    // Read for a fragment too: a new document means a new location to point at.
    const docPath = this.context.docPath();
    if (href.startsWith('#')) return this.fragmentLink(href);
    const link = attempt(() => this.context.linkResolver()(href, docPath));
    return link && isSafeUrl(link.href) ? link : null;
  });

  /** The node's image source after `isSafeUrl` and the host's resolver; null drops the image. */
  readonly resolvedSrc = computed<string | null>(() => {
    const raw = this.current().src;
    if (!raw || !isSafeUrl(raw)) return null;
    const src = attempt(() => this.context.assetResolver()(raw.trim(), this.context.docPath()));
    return src && isSafeUrl(src) ? src : null;
  });

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['node']) {
      this.canonical = normalize(this.node as DlExtendedValue);
      this.current.set(this.canonical);
      this.loadMath();
      this.loadHighlighter();
      this.diagramNote = this.isMermaid ? this.noteForDiagram() : null;
      if (this.isMermaid && !this.diagramNote) {
        this.mermaidSvg = null;
        this.mermaidService.render(this.codeText).then(svg => {
          this.mermaidSvg = svg;
          this.cdr.markForCheck();
        });
      } else {
        this.mermaidSvg = null;
      }
    }
  }

  /** A refused diagram claims none of the budget. */
  private noteForDiagram(): string | null {
    if (refusesDiagram(this.codeText)) return 'Not drawn: this diagram names a URL, an image or a CSS escape.';
    return this.context.claimDiagram() ? null : 'Not drawn: this document has more than 20 diagrams.';
  }

  get isMermaid(): boolean {
    return this.canonical.type === 'pre' && this.canonical.language === 'mermaid';
  }

  /** The fragment of the link as written, for the smooth scroll and the print twin. */
  get linkFragment(): string | undefined {
    if (!this.resolvedLink()) return undefined;
    const link = this.canonical.link!.trim();
    const i = link.indexOf('#');
    return i >= 0 ? link.slice(i + 1) || undefined : undefined;
  }

  get safeIcon(): string | null {
    return this.canonical.icon && SAFE_ICON_RE.test(this.canonical.icon)
      ? this.canonical.icon
      : null;
  }

  get inlineStyles(): Record<string, string> {
    const s: Record<string, string> = {};
    if (this.canonical.color && HEX_COLOR_RE.test(this.canonical.color)) {
      s['color'] = this.canonical.color;
    }
    if (this.canonical.background && HEX_COLOR_RE.test(this.canonical.background)) {
      s['background-color'] = this.canonical.background;
    }
    const fontFamily = this.canonical.fontFamily && ownString(FONT_FAMILY_MAP, this.canonical.fontFamily);
    if (fontFamily) {
      s['font-family'] = fontFamily;
    }
    if (this.canonical.align) {
      s['text-align'] = this.canonical.align;
    }
    return s;
  }

  get cssClasses(): string[] {
    const c: string[] = [];
    if (this.canonical.bold) c.push('dl-bold');
    if (this.canonical.italic) c.push('dl-italic');
    if (this.canonical.underline) c.push('dl-underline');
    if (this.canonical.strikethrough) c.push('dl-strikethrough');
    if (this.canonical.code && this.canonical.type !== 'pre') c.push('dl-code');
    if (this.canonical.fontSize) c.push(`dl-fs-${this.canonical.fontSize}`);
    return c;
  }

  get colorSwatch(): string | null {
    if (this.canonical.code && this.canonical.type !== 'pre' && this.canonical.text) {
      const match = HEX_COLOR_RE.exec(this.canonical.text);
      return match ? this.canonical.text : null;
    }
    return null;
  }

  get langClass(): string {
    return this.canonical.language ? `language-${this.canonical.language}` : '';
  }

  get elementId(): string | null {
    return this.canonical.id ?? null;
  }

  get headingLevel(): number {
    const lvl = this.canonical.level ?? 1;
    return Math.max(1, Math.min(6, lvl));
  }

  get displayLanguage(): string | null {
    const lang = this.canonical.language;
    if (!lang) return null;
    return ownString(DlNodeComponent.LANG_DISPLAY, lang) ?? lang;
  }

  get codeText(): string {
    if (this.canonical.type !== 'pre') return '';
    return (this.canonical.text ?? '') +
      (this.canonical.children?.map(c => c.text ?? '').join('') ?? '');
  }

  get lineNumbers(): string | null {
    if (this.canonical.type !== 'pre' || !this.canonical.language) return null;
    const code = this.codeText;
    if (!code) return null;
    const count = code.split('\n').length;
    return Array.from({ length: count }, (_, i) => i + 1).join('\n');
  }

  get highlightedHtml(): string | null {
    if (this.canonical.type !== 'pre' || !this.canonical.language) return null;
    if (this.canonical.children?.some(c => c.color)) return null;
    const code = this.codeText;
    // Past 64 KB the block shows plain: that bounds any grammar's worst case.
    if (!code || code.length > MAX_HIGHLIGHT) return null;
    return this.hlService.highlight(code, this.canonical.language);
  }

  /** The rendered formula; empty until KaTeX has loaded, which happens on the first formula. */
  mathHtml: SafeHtml | null = null;

  private loadMath(): void {
    const node = this.canonical;
    if (node.type !== 'math' || !node.text) {
      this.mathHtml = null;
      return;
    }
    const displayMode = node.displayMode ?? false;
    this.mathHtml = this.katexService.renderLoaded(node.text, displayMode);
    if (this.mathHtml) return;
    this.katexService.render(node.text, displayMode).then(html => {
      if (this.canonical !== node) return;
      this.mathHtml = html;
      this.cdr.markForCheck();
    });
  }

  /** Code shows plain until highlight.js has loaded, then re-renders highlighted. */
  private loadHighlighter(): void {
    if (this.canonical.type !== 'pre' || !this.canonical.language || this.isMermaid) return;
    if (this.hlService.loaded) return;
    this.hlService.load().then(() => this.cdr.markForCheck());
  }

  /**
   * Plain left clicks: an internal link goes to the host, a bare fragment
   * scrolls. Modified and middle clicks stay the browser's, which is why
   * both carry a real href.
   */
  onLinkClick(event: MouseEvent, link: RenderedLink): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    if (link.kind === 'internal') {
      this.context.navigate.emit(link);
    } else if (link.kind === 'fragment' && this.linkFragment) {
      const target = document.getElementById(this.linkFragment);
      // Not every DOM has it (jsdom, which hosts run their unit tests in).
      if (typeof target?.scrollIntoView === 'function') {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      if (target) focusTarget(target);
    }
  }

  /** The current path and query plus the fragment, so opening it in a new tab stays on this document. */
  private fragmentLink(fragment: string): FragmentLink {
    const here = this.location.pathname + this.location.search + fragment;
    return { kind: 'fragment', href: isSafeUrl(here) ? here : fragment };
  }

  async copyCode(): Promise<void> {
    const text = this.codeText;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      this.copied = true;
      this.cdr.markForCheck();
      setTimeout(() => {
        this.copied = false;
        this.cdr.markForCheck();
      }, 2000);
    } catch { /* clipboard API may be blocked */ }
  }

}
