import { inject, Injectable } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import type Katex from 'katex';

/** KaTeX, loaded on the first formula: a document without math never pulls it in. */
@Injectable({ providedIn: 'root' })
export class KatexService {
  private readonly sanitizer = inject(DomSanitizer);
  private katex: typeof Katex | null = null;
  private loading: Promise<void> | null = null;

  /** The rendered formula, or null while KaTeX has not loaded yet. */
  renderLoaded(latex: string, displayMode: boolean): SafeHtml | null {
    if (!this.katex) return null;
    const html = this.katex.renderToString(latex, {
      displayMode,
      throwOnError: false,
      // Explicit, not the default: documents are untrusted, so \href, \url
      // and \html* must never produce markup.
      trust: false,
      // Sizes such as \rule{200em}{1em} and \kern are capped at 10em, macro expansion at 1000 steps.
      maxSize: 10,
      maxExpand: 1000,
    });
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  async render(latex: string, displayMode: boolean): Promise<SafeHtml> {
    this.loading ??= import('katex').then(m => { this.katex = m.default; });
    await this.loading;
    return this.renderLoaded(latex, displayMode)!;
  }
}
