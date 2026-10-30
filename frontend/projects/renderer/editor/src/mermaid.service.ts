import { inject, Injectable } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import type { Mermaid } from 'mermaid';
import type { DOMPurify as Purifier } from 'dompurify';

/**
 * Mermaid's own list, which `secure` replaces, plus every key that can turn HTML labels or CSS back on, and
 * `arrowMarkerAbsolute`, which writes the page's URL into every marker. Denied at any depth.
 */
const SECURE_KEYS = [
  'secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering', 'maxEdges',
  'htmlLabels', 'flowchart', 'themeCSS', 'fontFamily', 'altFontFamily', 'themeVariables', 'arrowMarkerAbsolute',
];

/** Strict mode still lets these through Mermaid's DOMPurify: links, forms, images, embedded documents. */
const FORBID_TAGS = [
  'a', 'form', 'input', 'button', 'textarea', 'select', 'img', 'image', 'iframe',
  'object', 'embed', 'use', 'foreignObject',
];
const FORBID_ATTR = ['href', 'xlink:href', 'action', 'formaction', 'src'];

/**
 * Diagram text the renderer never hands to Mermaid. Mermaid lays a diagram out in the live page, so the
 * browser fetches what its CSS and image shapes name before the second pass below sees the SVG. A
 * blocklist of the routes known to fetch, not a proof that nothing else can: `fetching` is tested on the
 * text with its backslashes removed, `cssEscape` on the raw text.
 */
export const REFUSED_DIAGRAM = {
  fetching: /url\s*\(|image-set|src\s*\(|@import|\bimg["']?\s*:/i,
  cssEscape: /\\[0-9a-f]/i,
} as const;

/** True when the diagram stays code: its text names a URL, an image or a CSS escape. */
export function refusesDiagram(code: string): boolean {
  return REFUSED_DIAGRAM.cssEscape.test(code) || REFUSED_DIAGRAM.fetching.test(code.replace(/\\/g, ''));
}

/** A URL in any attribute; Mermaid's own markers and clip paths are same-document `url(#id)` and stay. */
const URL_REFERENCE = /url\s*\((?!#)/i;
/** What opens a fetch in CSS. No `)` is needed: the CSS parser closes an open function at the end of the value. */
const FETCHING_CSS = /url\s*\((?!#)|image-set\s*\(|src\s*\(|@import/i;

/** Backslashes go first so escapes can't hide a name; a hex escape is refused outright. */
function namesUrl(value: string): boolean {
  return REFUSED_DIAGRAM.cssEscape.test(value) || URL_REFERENCE.test(value.replace(/\\/g, ''));
}

/** Any `@import` matches, so emptying the text leaves none however the keyword was nested. */
function fetchesInCss(css: string): boolean {
  return REFUSED_DIAGRAM.cssEscape.test(css) || FETCHING_CSS.test(css.replace(/\\/g, ''));
}

/** Mermaid and the second sanitiser, loaded on the first diagram: a document without one never pulls them in. */
@Injectable({ providedIn: 'root' })
export class MermaidService {
  private readonly sanitizer = inject(DomSanitizer);
  private loading: Promise<{ mermaid: Mermaid; purifier: Purifier }> | null = null;
  private counter = 0;
  private queue: Promise<unknown> = Promise.resolve();

  /** Diagrams render one after another, yielding to the page between them. */
  render(code: string): Promise<SafeHtml | null> {
    const run = this.queue
      .then(() => new Promise(resolve => setTimeout(resolve)))
      .then(() => this.renderNow(code));
    // A failed load must not stall every later diagram.
    this.queue = run.catch(() => null);
    return run;
  }

  private async renderNow(code: string): Promise<SafeHtml | null> {
    if (refusesDiagram(code)) return null;
    this.loading ??= load();
    const { mermaid, purifier } = await this.loading;
    const container = document.createElement('div');
    container.style.position = 'absolute';
    container.style.left = '-9999px';
    document.body.appendChild(container);
    try {
      const { svg } = await mermaid.render('mermaid-' + this.counter++, code, container);
      return this.sanitizer.bypassSecurityTrustHtml(purify(purifier, svg));
    } catch {
      return null;
    } finally {
      container.remove();
    }
  }
}

async function load(): Promise<{ mermaid: Mermaid; purifier: Purifier }> {
  const [{ default: mermaid }, { default: DOMPurify }] = await Promise.all([import('mermaid'), import('dompurify')]);
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    htmlLabels: false,
    flowchart: { htmlLabels: false },
    secure: SECURE_KEYS,
  });
  // An instance of its own, so the hooks Mermaid adds to the global DOMPurify never apply here.
  const purifier = DOMPurify(window);
  purifier.addHook('uponSanitizeAttribute', (_node, data) => {
    if (namesUrl(data.attrValue) || (data.attrName === 'style' && fetchesInCss(data.attrValue))) data.keepAttr = false;
  });
  purifier.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName === 'style' && node.textContent && fetchesInCss(node.textContent)) node.textContent = '';
  });
  return { mermaid, purifier };
}

function purify(purifier: Purifier, svg: string): string {
  return purifier.sanitize(svg, {
    USE_PROFILES: { svg: true, svgFilters: true },
    ADD_TAGS: ['style'],
    FORBID_TAGS,
    FORBID_ATTR,
  });
}
