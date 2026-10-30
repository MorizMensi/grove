import { inject, Injectable } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import type { Mermaid } from 'mermaid';
import type { DOMPurify as Purifier } from 'dompurify';

/** Mermaid's own list, which `secure` replaces, plus every key that can turn HTML labels or CSS back on. */
const SECURE_KEYS = [
  'secure', 'securityLevel', 'startOnLoad', 'maxTextSize', 'suppressErrorRendering', 'maxEdges',
  'htmlLabels', 'flowchart', 'themeCSS', 'fontFamily', 'altFontFamily', 'themeVariables',
];

/** Strict mode still lets these through Mermaid's DOMPurify: links, forms, images, embedded documents. */
const FORBID_TAGS = [
  'a', 'form', 'input', 'button', 'textarea', 'select', 'img', 'image', 'iframe',
  'object', 'embed', 'use', 'foreignObject',
];
const FORBID_ATTR = ['href', 'xlink:href', 'action', 'formaction', 'src'];

/** Anything in CSS that can fetch: url(), image-set(), @import; backslashes go first so escapes can't hide them. */
function stripFetchingCss(css: string): string {
  return css
    .replace(/\\/g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\s*\([^)]*\)/gi, 'none')
    .replace(/image-set\s*\([^)]*\)/gi, 'none');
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
    if (data.attrName === 'style') data.attrValue = stripFetchingCss(data.attrValue);
  });
  purifier.addHook('uponSanitizeElement', (node, data) => {
    if (data.tagName === 'style' && node.textContent) node.textContent = stripFetchingCss(node.textContent);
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
