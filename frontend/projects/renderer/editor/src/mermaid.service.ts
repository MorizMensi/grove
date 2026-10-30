import { inject, Injectable } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import mermaid from 'mermaid';
import DOMPurify from 'dompurify';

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

@Injectable({ providedIn: 'root' })
export class MermaidService {
  private readonly sanitizer = inject(DomSanitizer);
  // An instance of its own, so the hooks Mermaid adds to the global DOMPurify never apply here.
  private readonly purifier = DOMPurify(window);
  private initialized = false;
  private counter = 0;

  constructor() {
    this.purifier.addHook('uponSanitizeAttribute', (_node, data) => {
      if (data.attrName === 'style') data.attrValue = stripFetchingCss(data.attrValue);
    });
    this.purifier.addHook('uponSanitizeElement', (node, data) => {
      if (data.tagName === 'style' && node.textContent) node.textContent = stripFetchingCss(node.textContent);
    });
  }

  async render(code: string): Promise<SafeHtml | null> {
    if (!this.initialized) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        htmlLabels: false,
        flowchart: { htmlLabels: false },
        secure: SECURE_KEYS,
      });
      this.initialized = true;
    }
    const container = document.createElement('div');
    container.style.position = 'absolute';
    container.style.left = '-9999px';
    document.body.appendChild(container);
    try {
      const { svg } = await mermaid.render('mermaid-' + this.counter++, code, container);
      return this.sanitizer.bypassSecurityTrustHtml(this.purify(svg));
    } catch {
      return null;
    } finally {
      container.remove();
    }
  }

  private purify(svg: string): string {
    return this.purifier.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['style'],
      FORBID_TAGS,
      FORBID_ATTR,
    });
  }
}
