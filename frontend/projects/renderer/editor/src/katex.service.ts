import { inject, Injectable } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import katex from 'katex';

@Injectable({ providedIn: 'root' })
export class KatexService {
  private readonly sanitizer = inject(DomSanitizer);

  render(latex: string, displayMode: boolean): SafeHtml {
    const html = katex.renderToString(latex, {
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
}
