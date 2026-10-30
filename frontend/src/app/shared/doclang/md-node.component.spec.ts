import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import mermaid from 'mermaid';
import { MdNodeComponent } from './md-node.component';

/**
 * Pins what Grove renders today through `<md-node>`, the surface its file
 * preview and chat modal use. The document is routed at `/docs/guide` under
 * Grove's catch-all route, so relative links and images resolve against
 * `docs/`. These specs are the contract the renderer library must keep:
 * they describe behaviour, not structure, and include today's gaps
 * (footnotes and task-list checkboxes are dropped) as they are.
 */

let markdown = '';

@Component({
  standalone: true,
  imports: [MdNodeComponent],
  template: `<md-node [markdown]="markdown" />`,
})
class HostComponent {
  readonly markdown = markdown;
}

const DOC_URL = '/docs/guide';
let harness: RouterTestingHarness;

type Ready = string | ((root: HTMLElement) => boolean);

/** Every formula has been rendered (KaTeX loads on the first one). */
const allMath: Ready = root => {
  const math = Array.from(root.querySelectorAll('.math-inline, .math-block'));
  return math.length > 0 && math.every(el => el.childElementCount > 0);
};

async function render(md: string, ready: Ready = 'dl-node'): Promise<HTMLElement> {
  markdown = md;
  TestBed.configureTestingModule({
    providers: [provideRouter([{ path: '**', component: HostComponent }])],
  });
  harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(DOC_URL);
  const root = harness.routeNativeElement as HTMLElement;
  await waitFor(() => {
    harness.detectChanges();
    return typeof ready === 'string' ? root.querySelector(ready) !== null : ready(root);
  });
  return root;
}

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for render');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

function anchors(root: HTMLElement): HTMLAnchorElement[] {
  return Array.from(root.querySelectorAll('a'));
}

function screenLink(root: HTMLElement): HTMLAnchorElement {
  const a = root.querySelector<HTMLAnchorElement>('a.dl-link-screen');
  if (!a) throw new Error('no internal link rendered');
  return a;
}

function text(root: HTMLElement): string {
  return (root.textContent ?? '').replace(/\s+/g, ' ').trim();
}

describe('md-node (Grove rendering contract)', () => {
  describe('blocks', () => {
    it('renders nothing for empty markdown', async () => {
      markdown = '';
      TestBed.configureTestingModule({
        providers: [provideRouter([{ path: '**', component: HostComponent }])],
      });
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl(DOC_URL);
      await new Promise(resolve => setTimeout(resolve, 50));
      harness.detectChanges();
      expect(harness.routeNativeElement?.querySelector('dl-node')).toBeNull();
    });

    it('gives headings their level and a slug id, de-duplicated', async () => {
      const root = await render('# Hello World\n\n## Hello World\n\n### Café au lait!');
      expect(root.querySelector('h1')?.id).toBe('hello-world');
      expect(root.querySelector('h2')?.id).toBe('hello-world-1');
      expect(root.querySelector('h3')?.id).toBe('caf-au-lait');
      expect(root.querySelector('h1')?.textContent?.trim()).toBe('Hello World');
    });

    it('renders paragraphs with inline formatting classes', async () => {
      const root = await render('Some **bold**, *italic*, ~~gone~~ and `code`.');
      expect(root.querySelector('p')).toBeTruthy();
      expect(root.querySelector('.dl-bold')?.textContent?.trim()).toBe('bold');
      expect(root.querySelector('.dl-italic')?.textContent?.trim()).toBe('italic');
      expect(root.querySelector('.dl-strikethrough')?.textContent?.trim()).toBe('gone');
      expect(root.querySelector('.dl-code')?.textContent?.trim()).toBe('code');
    });

    it('renders unordered, ordered and nested lists', async () => {
      const root = await render('- a\n- b\n  - c\n\n1. one\n2. two');
      expect(root.querySelectorAll('ul').length).toBe(2);
      expect(root.querySelectorAll('ol li').length).toBe(2);
      expect(root.querySelector('ul ul li')?.textContent?.trim()).toBe('c');
    });

    it('renders blockquotes and thematic breaks', async () => {
      const root = await render('> quoted\n\n---');
      expect(root.querySelector('blockquote')?.textContent?.trim()).toBe('quoted');
      expect(root.querySelector('hr')).toBeTruthy();
    });

    it('renders tables with header cells and column alignment', async () => {
      const root = await render('| a | b | c |\n|:-:|--:|---|\n| 1 | 2 | 3 |');
      expect(root.querySelector('.table-wrapper > table')).toBeTruthy();
      const th = Array.from(root.querySelectorAll<HTMLElement>('th'));
      expect(th.map(c => c.textContent?.trim())).toEqual(['a', 'b', 'c']);
      expect(th[0].style.textAlign).toBe('center');
      expect(th[1].style.textAlign).toBe('right');
      expect(th[2].style.textAlign).toBe('');
      expect(Array.from(root.querySelectorAll('td')).map(c => c.textContent?.trim()))
        .toEqual(['1', '2', '3']);
    });
  });

  describe('code', () => {
    it('highlights a known language with label, copy button and line numbers', async () => {
      const root = await render('```ts\nconst x = 1;\nlet y = 2;\n```', '.hljs-keyword');
      expect(root.querySelector('.language-label')?.textContent?.trim()).toBe('TypeScript');
      expect(root.querySelector('.copy-btn')?.textContent?.trim()).toBe('Copy');
      const code = root.querySelector('code.language-ts');
      expect(code?.getAttribute('data-line-numbers')).toBe('1\n2');
      expect(code?.querySelector('.hljs-keyword')?.textContent).toBe('const');
    });

    it('shows an unknown language as plain text under its own label', async () => {
      const root = await render('```foo\n<b>raw</b>\n```');
      expect(root.querySelector('.language-label')?.textContent?.trim()).toBe('foo');
      const code = root.querySelector('code.language-foo');
      expect(code?.querySelector('[class^="hljs"]')).toBeNull();
      expect(code?.querySelector('b')).toBeNull();
      expect(code?.textContent).toContain('<b>raw</b>');
    });

    it('renders a fence without a language with no header', async () => {
      const root = await render('```\nplain\n```');
      expect(root.querySelector('.code-block-header')).toBeNull();
      expect(root.querySelector('pre > code')?.textContent).toContain('plain');
    });
  });

  describe('math', () => {
    it('renders inline and display math with KaTeX', async () => {
      const root = await render('Inline $a^2$.\n\n$$\n\\int x\\,dx\n$$', allMath);
      expect(root.querySelector('span.math-inline .katex')).toBeTruthy();
      expect(root.querySelector('div.math-block .katex-display')).toBeTruthy();
    });

    it('shows a TeX parse error inline instead of throwing', async () => {
      const root = await render('$x^$', allMath);
      expect(root.querySelector('.math-inline .katex-error')).toBeTruthy();
    });

    it('does not trust TeX: \\href and \\url produce no links', async () => {
      const root = await render(
        '$\\href{javascript:alert(1)}{x}$ and $\\url{https://example.com}$',
        allMath,
      );
      expect(root.querySelector('.math-inline a')).toBeNull();
      expect(root.innerHTML).not.toContain('href="javascript:');
    });
  });

  describe('mermaid', () => {
    it('renders a diagram as SVG', async () => {
      const root = await render('```mermaid\ngraph TD\n  A --> B\n```', '.mermaid-diagram svg');
      expect(root.querySelector('.mermaid-diagram svg')).toBeTruthy();
    });

    it('initialises Mermaid with securityLevel strict', async () => {
      const spy = spyOn(mermaid, 'initialize').and.callThrough();
      await render('```mermaid\ngraph TD\n  A --> B\n```', '.mermaid-diagram svg');
      expect(spy).toHaveBeenCalledWith(jasmine.objectContaining({ securityLevel: 'strict' }));
    });

    it('strips scripted labels and javascript: click targets', async () => {
      const root = await render(
        '```mermaid\ngraph TD\n  A["<img src=x onerror=alert(1)>"] --> B\n  click A "javascript:alert(1)"\n```',
        '.mermaid-diagram svg',
      );
      const svg = root.querySelector('.mermaid-diagram svg')!;
      expect(svg.querySelector('[onerror]')).toBeNull();
      expect(svg.innerHTML).not.toContain('javascript:');
    });
  });

  describe('links', () => {
    it('routes a relative .md link to its document without the extension', async () => {
      const root = await render('[o](other.md)');
      expect(screenLink(root).getAttribute('href')).toBe('/docs/other');
    });

    it('keeps the fragment and adds a print twin pointing at it', async () => {
      const root = await render('[o](other.md#sec)');
      expect(screenLink(root).getAttribute('href')).toBe('/docs/other#sec');
      expect(root.querySelector('a.dl-link-print')?.getAttribute('href')).toBe('#sec');
    });

    it('resolves ./ and ../ against the document directory', async () => {
      const root = await render('[a](../top.md) [b](./sub/deep.md)');
      const hrefs = anchors(root).map(a => a.getAttribute('href'));
      expect(hrefs).toEqual(['/top', '/docs/sub/deep']);
    });

    it('passes a non-markdown extension as a query parameter', async () => {
      const root = await render('[f](file.pdf)');
      expect(screenLink(root).getAttribute('href')).toBe('/docs/file?extension=pdf');
    });

    it('links a bare fragment to the current document', async () => {
      const root = await render('[s](#sec)');
      expect(screenLink(root).getAttribute('href')).toBe('/docs/guide#sec');
      expect(root.querySelector('a.dl-link-print')?.getAttribute('href')).toBe('#sec');
    });

    it('scrolls to a bare fragment on a plain click and stays on the document', async () => {
      const scroll = spyOn(Element.prototype, 'scrollIntoView');
      const root = await render('# Sec\n\n[s](#sec)');
      screenLink(root).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      await new Promise(resolve => setTimeout(resolve, 20));
      expect(TestBed.inject(Router).url).toBe(DOC_URL);
      expect(scroll.calls.mostRecent()?.object).toBe(root.querySelector('#sec')!);
    });

    it('points a bare fragment at the new document after a later navigation', async () => {
      const root = await render('[s](#sec)');
      await TestBed.inject(Router).navigateByUrl('/docs/other');
      await waitFor(() => {
        harness.detectChanges();
        return root.querySelector('a.dl-link-screen')?.getAttribute('href') === '/docs/other#sec';
      }, 2000).catch(() => undefined);
      expect(screenLink(root).getAttribute('href')).toBe('/docs/other#sec');
    });

    it('sends a link that climbs above the root to the root', async () => {
      const root = await render('[x](../../../x.md)');
      expect(screenLink(root).getAttribute('href')).toBe('/');
    });

    it('treats a leading slash as relative to the document directory', async () => {
      const root = await render('[x](/abs/x.md)');
      expect(screenLink(root).getAttribute('href')).toBe('/docs/abs/x');
    });

    it('opens http(s) and mailto links in a new tab, unrouted', async () => {
      const root = await render('[e](https://example.com/a) [m](mailto:a@example.com)');
      const [web, mail] = anchors(root);
      expect(web.getAttribute('href')).toBe('https://example.com/a');
      expect(web.target).toBe('_blank');
      expect(web.rel).toBe('noopener noreferrer');
      expect(web.classList.contains('dl-link-screen')).toBeFalse();
      expect(mail.getAttribute('href')).toBe('mailto:a@example.com');
      expect(mail.target).toBe('_blank');
    });

    it('navigates in-app on a plain click of an internal link', async () => {
      const root = await render('[o](other.md#sec)');
      const link = screenLink(root);
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      await waitFor(() => TestBed.inject(Router).url !== DOC_URL);
      expect(TestBed.inject(Router).url).toBe('/docs/other#sec');
    });

    it('leaves a modified click to the browser', async () => {
      const root = await render('[o](other.md)');
      let preventedByRenderer: boolean | null = null;
      const guard = (e: Event) => { preventedByRenderer = e.defaultPrevented; e.preventDefault(); };
      document.addEventListener('click', guard);
      try {
        screenLink(root).dispatchEvent(new MouseEvent('click', {
          bubbles: true, cancelable: true, button: 0, ctrlKey: true,
        }));
      } finally {
        document.removeEventListener('click', guard);
      }
      expect(preventedByRenderer).toBeFalse();
      expect(TestBed.inject(Router).url).toBe(DOC_URL);
    });
  });

  describe('images', () => {
    it('serves a relative image from /_content/ against the document directory', async () => {
      const root = await render('![a](img/p.png) ![b](../p.png)', 'img');
      const imgs = Array.from(root.querySelectorAll('img'));
      expect(imgs.map(i => i.getAttribute('src'))).toEqual(['/_content/docs/img/p.png', '/_content/p.png']);
      expect(imgs[0].alt).toBe('a');
    });

    it('keeps absolute paths and http(s) URLs as written', async () => {
      const root = await render('![a](/abs.png) ![b](https://example.com/p.png)', 'img');
      expect(Array.from(root.querySelectorAll('img')).map(i => i.getAttribute('src')))
        .toEqual(['/abs.png', 'https://example.com/p.png']);
    });

    it('drops an image that climbs above the root', async () => {
      const root = await render('before ![a](../../p.png) after');
      expect(root.querySelector('img')).toBeNull();
    });
  });

  describe('security', () => {
    const unsafe = [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      '&#106;avascript:alert(1)',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
    ];

    for (const url of unsafe) {
      it(`drops the link but keeps its text for ${url}`, async () => {
        const root = await render(`[click me](${url})`);
        expect(anchors(root)).toEqual([]);
        expect(text(root)).toBe('click me');
      });

      it(`drops the image for ${url}`, async () => {
        const root = await render(`before ![x](${url}) after`);
        expect(root.querySelector('img')).toBeNull();
      });
    }

    for (const url of ['//evil.example/a', '/\\evil.example/b', '\\\\evil/c']) {
      it(`treats ${url} as another origin: no link, no image`, async () => {
        const root = await render(`[t](${url}) ![i](${url}) after`);
        expect(root.querySelector('a, img')).toBeNull();
        expect(text(root)).toContain('t');
      });
    }

    it('drops an autolink with an unsafe scheme', async () => {
      const root = await render('see <javascript:alert(1)>');
      expect(anchors(root)).toEqual([]);
    });

    it('drops raw HTML, block and inline', async () => {
      const root = await render(
        '<script>alert(1)</script>\n\n<div class="x">block</div>\n\n'
        + 'a <img src=x onerror="alert(1)"> b <a href="javascript:alert(1)">c</a> d',
      );
      expect(root.querySelector('script, div.x, img, iframe')).toBeNull();
      expect(anchors(root)).toEqual([]);
      expect(text(root)).not.toContain('alert');
      expect(text(root)).not.toContain('block');
      expect(text(root)).toContain('a b c d');
    });
  });

  describe('dropped today (pinned as they are)', () => {
    it('drops footnote references and definitions', async () => {
      const root = await render('Text[^1].\n\n[^1]: The note.');
      expect(text(root)).toBe('Text.');
      expect(root.querySelector('sup, section, .footnotes')).toBeNull();
    });

    it('drops task-list checkboxes but keeps the item text', async () => {
      const root = await render('- [ ] todo\n- [x] done');
      expect(root.querySelector('input')).toBeNull();
      expect(Array.from(root.querySelectorAll('li')).map(li => li.textContent?.trim()))
        .toEqual(['todo', 'done']);
      expect(text(root)).not.toContain('[');
    });
  });
});

describe('md-node styling under Grove\'s theme', () => {
  const html = document.documentElement;
  let saved: { theme?: string; mode?: string };

  beforeEach(() => {
    saved = { theme: html.dataset['theme'], mode: html.dataset['mode'] };
    html.dataset['theme'] = 'grove';
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete html.dataset[key];
      else html.dataset[key] = value;
    }
  });

  /** What Grove's own token computes to for one property, outside the renderer. */
  function token(property: string, name: string): string {
    const probe = document.createElement('div');
    probe.style.setProperty(property, `var(${name})`);
    document.body.appendChild(probe);
    const value = getComputedStyle(probe).getPropertyValue(property);
    probe.remove();
    return value;
  }

  function computed(root: HTMLElement, selector: string, property: string): string {
    return getComputedStyle(root.querySelector(selector)!).getPropertyValue(property);
  }

  const DOC = '# Title\n\n## Second\n\nSee [o](other.md) and `code`.\n\n> quoted\n\n'
    + '| a |\n|---|\n| 1 |\n\n```ts\nconst x = 1;\n```';

  const samples: [string, string, string][] = [
    ['h1', 'color', '--color-text-heading'],
    ['h1', 'font-size', '--font-size-4xl'],
    ['h1', 'border-bottom-color', '--color-border-default'],
    ['h2', 'margin-top', '--space-12'],
    ['a.dl-link-screen', 'color', '--color-text-link'],
    ['.dl-code', 'background-color', '--color-bg-code-inline'],
    ['.dl-code', 'color', '--color-text-code-inline'],
    ['.dl-code', 'font-family', '--font-mono'],
    ['td', 'padding-left', '--space-4'],
    ['td', 'border-bottom-color', '--color-border-default'],
    ['blockquote', 'border-left-color', '--color-border-strong'],
    ['.hljs-keyword', 'color', '--hljs-keyword'],
  ];

  for (const mode of ['light', 'dark']) {
    it(`reads Grove's tokens in ${mode} mode`, async () => {
      html.dataset['mode'] = mode;
      const root = await render(DOC, '.hljs-keyword');
      for (const [selector, property, name] of samples) {
        expect(`${selector} ${property}: ${computed(root, selector, property)}`)
          .toBe(`${selector} ${property}: ${token(property, name)}`);
      }
    });
  }

  it('inverts Mermaid diagrams in dark mode only', async () => {
    html.dataset['mode'] = 'light';
    const root = await render('```mermaid\ngraph TD\n  A --> B\n```', '.mermaid-diagram svg');
    expect(computed(root, '.mermaid-diagram svg', 'filter')).toBe('none');
    html.dataset['mode'] = 'dark';
    expect(computed(root, '.mermaid-diagram svg', 'filter')).toBe('invert(0.93) hue-rotate(180deg)');
  });
});
