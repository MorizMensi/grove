import { Component, ErrorHandler, signal } from '@angular/core';
import { PlatformLocation } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DOC_CONVERTER, DocRendererComponent } from './doc-renderer.component';
import { DlNode } from 'grovemd-renderer/doclang';
import { markdownToDocLang } from 'grovemd-renderer/doclang';
import { AssetResolver, InternalLink, LinkResolver, defaultAssetResolver, defaultLinkResolver } from 'grovemd-renderer';

/**
 * The renderer's contract with its host, without a router: the host decides
 * where links and images go, the renderer guarantees nothing unsafe reaches
 * the resolvers or comes back out of them.
 */

@Component({
  standalone: true,
  imports: [DocRendererComponent],
  template: `
    <grovemd-renderer
      [markdown]="markdown()"
      [docPath]="docPath()"
      [linkResolver]="linkResolver()"
      [assetResolver]="assetResolver()"
      (navigate)="navigated.push($event)"
      (error)="errors.push($event)"/>`,
})
class HostComponent {
  readonly errors: unknown[] = [];
  readonly markdown = signal<string | null>(null);
  readonly docPath = signal('guides/intro.md');
  readonly linkResolver = signal<LinkResolver>(defaultLinkResolver);
  readonly assetResolver = signal<AssetResolver>(defaultAssetResolver);
  readonly navigated: InternalLink[] = [];
}

const internal = (href: string): InternalLink => ({ kind: 'internal', href: `/app/${href}`, route: `app/${href}` });

let fixture: ComponentFixture<HostComponent>;
let host: HostComponent;

async function render(md: string, ready = 'dl-node'): Promise<HTMLElement> {
  host.markdown.set(md);
  const root = fixture.nativeElement as HTMLElement;
  const deadline = Date.now() + 5000;
  for (;;) {
    fixture.detectChanges();
    if (root.querySelector(ready)) return root;
    if (Date.now() > deadline) throw new Error('timed out waiting for render');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
}

/** Clicks, keeps the browser from following the link, and says whether the renderer prevented it first. */
function click(el: Element, init: MouseEventInit = {}): boolean {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init });
  let preventedByRenderer = false;
  const guard = (e: Event) => { preventedByRenderer = e.defaultPrevented; e.preventDefault(); };
  document.addEventListener('click', guard);
  try {
    el.dispatchEvent(event);
  } finally {
    document.removeEventListener('click', guard);
  }
  return preventedByRenderer;
}

describe('DocRendererComponent', () => {
  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  it('renders nothing without markdown', async () => {
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 20));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('dl-node')).toBeNull();
  });

  it('renders a one-block document without a wrapper, as before', async () => {
    const root = await render('# Only');
    expect(root.querySelector('grovemd-renderer > dl-node > h1')).not.toBeNull();
  });

  it('wraps a document of several blocks in one inline wrapper, as before', async () => {
    const root = await render('# One\n\ntwo');
    expect(root.querySelector('grovemd-renderer > dl-node > span > dl-node > h1')).not.toBeNull();
  });

  describe('links', () => {
    it('hands the trimmed href and the docPath to the link resolver', async () => {
      const resolver = jasmine.createSpy<LinkResolver>('linkResolver').and.returnValue(null);
      host.linkResolver.set(resolver);
      await render('[a](  ../b.md#x  )');
      expect(resolver).toHaveBeenCalledWith('../b.md#x', 'guides/intro.md');
    });

    it('renders an external link in a new tab', async () => {
      host.linkResolver.set(href => ({ kind: 'external', href: href + '?ref=1' }));
      const root = await render('[a](https://example.com/)');
      const a = root.querySelector('a')!;
      expect(a.getAttribute('href')).toBe('https://example.com/?ref=1');
      expect(a.target).toBe('_blank');
      expect(a.rel).toBe('noopener noreferrer');
    });

    it('emits navigate on a plain click of an internal link and keeps the browser out', async () => {
      host.linkResolver.set(href => internal(href));
      const root = await render('[a](b.md)');
      const a = root.querySelector('a.dl-link-screen')!;
      expect(a.getAttribute('href')).toBe('/app/b.md');
      const prevented = click(a);
      expect(host.navigated).toEqual([internal('b.md')]);
      expect(prevented).toBeTrue();
    });

    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey', 'altKey'] as const) {
      it(`leaves a click with ${modifier} to the browser`, async () => {
        host.linkResolver.set(href => internal(href));
        const root = await render('[a](b.md)');
        expect(click(root.querySelector('a.dl-link-screen')!, { [modifier]: true })).toBeFalse();
        expect(host.navigated).toEqual([]);
      });
    }

    it('adds a print twin for an internal link with a fragment', async () => {
      host.linkResolver.set(href => internal(href));
      const root = await render('[a](b.md#part)');
      expect(root.querySelector('a.dl-link-print')?.getAttribute('href')).toBe('#part');
    });

    it('renders the text alone when the resolver returns null', async () => {
      host.linkResolver.set(() => null);
      const root = await render('[just text](b.md)');
      expect(root.querySelector('a')).toBeNull();
      expect(root.textContent).toContain('just text');
    });

    it('keeps the text when the link resolver throws', async () => {
      host.linkResolver.set(() => { throw new Error('resolver bug'); });
      host.assetResolver.set(() => { throw new Error('resolver bug'); });
      const root = await render('before [kept text](b.md) ![i](p.png) after');
      expect(root.querySelector('a, img')).toBeNull();
      expect(root.textContent).toContain('before kept text');
      expect(root.textContent).toContain('after');
    });

    it('never hands an unsafe href to the resolver', async () => {
      const resolver = jasmine.createSpy<LinkResolver>('linkResolver').and.callFake(href => internal(href));
      host.linkResolver.set(resolver);
      const root = await render('[a](javascript:alert(1)) [b](data:text/html,x) [c](ok.md)');
      expect(resolver.calls.allArgs().map(args => args[0])).toEqual(['ok.md']);
      expect(root.querySelectorAll('a').length).toBe(1);
    });

    it('drops a link whose resolved href is unsafe', async () => {
      host.linkResolver.set(() => ({ kind: 'external', href: 'javascript:alert(1)' }));
      const root = await render('[a](https://example.com/)');
      expect(root.querySelector('a')).toBeNull();
      expect(root.textContent).toContain('a');
    });

    it('does not scroll for a link to another document with a fragment', async () => {
      host.linkResolver.set(href => internal(href));
      const scroll = spyOn(Element.prototype, 'scrollIntoView');
      const root = await render('# Part\n\n[a](b.md#part)');
      click(root.querySelector('a.dl-link-screen')!);
      expect(host.navigated).toEqual([internal('b.md#part')]);
      expect(scroll).not.toHaveBeenCalled();
    });

    describe('bare fragments', () => {
      const here = () => {
        const location = TestBed.inject(PlatformLocation);
        return location.pathname + location.search;
      };

      it('never asks the resolver and links to the current location', async () => {
        const resolver = jasmine.createSpy<LinkResolver>('linkResolver').and.returnValue(null);
        host.linkResolver.set(resolver);
        const root = await render('# Sec\n\n[s](#sec)');
        expect(resolver).not.toHaveBeenCalled();
        expect(root.querySelector('a.dl-link-screen')?.getAttribute('href')).toBe(here() + '#sec');
      });

      it('scrolls on a plain click and emits no navigate', async () => {
        host.linkResolver.set(href => internal(href));
        const scroll = spyOn(Element.prototype, 'scrollIntoView');
        const root = await render('# Sec\n\n[s](#sec)');
        expect(click(root.querySelector('a.dl-link-screen')!)).toBeTrue();
        expect(scroll).toHaveBeenCalledTimes(1);
        expect(scroll.calls.mostRecent().object).toBe(root.querySelector("#sec")!);
        expect(host.navigated).toEqual([]);
      });

      it('moves focus to the target on a plain click, so the next Tab starts there', async () => {
        spyOn(Element.prototype, 'scrollIntoView');
        const root = await render('# Sec\n\n[s](#sec)');
        const heading = root.querySelector<HTMLElement>('#sec')!;
        click(root.querySelector('a.dl-link-screen')!);
        expect(document.activeElement).toBe(heading);
        expect(heading.getAttribute('tabindex')).toBe('-1');
      });

      it('moves no focus and adds no tabindex until a link is clicked', async () => {
        const before = document.activeElement;
        const root = await render('# Sec\n\n[s](#sec)\n\n[t](#nowhere)');
        expect(document.activeElement).toBe(before);
        expect(root.querySelector('#sec')!.hasAttribute('tabindex')).toBeFalse();
        click(root.querySelectorAll('a.dl-link-screen')[1]);
        expect(document.activeElement).toBe(before);
        expect(root.querySelector('[tabindex]:not(.dl-link-print)')).toBeNull();
      });

      it('leaves a modified click to the browser', async () => {
        const scroll = spyOn(Element.prototype, 'scrollIntoView');
        const root = await render('# Sec\n\n[s](#sec)');
        expect(click(root.querySelector('a.dl-link-screen')!, { metaKey: true })).toBeFalse();
        expect(scroll).not.toHaveBeenCalled();
        expect(host.navigated).toEqual([]);
        expect(document.activeElement).not.toBe(root.querySelector('#sec'));
        expect(root.querySelector('#sec')!.hasAttribute('tabindex')).toBeFalse();
      });

      it('clicks without error where the DOM has no scrollIntoView (jsdom)', async () => {
        const errors: unknown[] = [];
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: ErrorHandler, useValue: { handleError: (e: unknown) => errors.push(e) } }] });
        fixture = TestBed.createComponent(HostComponent);
        host = fixture.componentInstance;
        const root = await render('# Sec\n\n[s](#sec)');
        const original = Element.prototype.scrollIntoView;
        delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
        try {
          expect(click(root.querySelector('a.dl-link-screen')!)).toBeTrue();
        } finally {
          Element.prototype.scrollIntoView = original;
        }
        expect(errors).toEqual([]);
      });

      it('works without host resolvers', async () => {
        const root = await render('[s](#sec)');
        expect(root.querySelector('a.dl-link-screen')?.getAttribute('href')).toBe(here() + '#sec');
      });
    });

    it('re-resolves when docPath changes', async () => {
      host.linkResolver.set((href, docPath) => internal(`${docPath}/${href}`));
      const root = await render('[a](b.md)');
      host.docPath.set('other.md');
      await render('[a](b.md)', 'a[href="/app/other.md/b.md"]');
      expect(root.querySelector('a')?.getAttribute('href')).toBe('/app/other.md/b.md');
    });
  });

  describe('code blocks', () => {
    it('keeps line numbers out of the accessibility tree and out of a copy', async () => {
      const root = await render('```ts\nconst a = 1;\nconst b = 2;\n```', 'code[data-line-numbers]');
      const code = root.querySelector('code[data-line-numbers]')!;
      const numbers = getComputedStyle(code, '::before');
      // The alternative text after `/` is what assistive technology reads: nothing.
      expect(numbers.content).toMatch(/\/\s*""$/);
      expect(numbers.content).toContain('1');
      expect(numbers.userSelect).toBe('none');
      expect(code.textContent).toBe('const a = 1;\nconst b = 2;');
    });
  });

  describe('images', () => {
    it('hands the trimmed src and the docPath to the asset resolver', async () => {
      const resolver = jasmine.createSpy<AssetResolver>('assetResolver').and.returnValue('/assets/p.png');
      host.assetResolver.set(resolver);
      const root = await render('![p](img/p.png)', 'img');
      expect(resolver).toHaveBeenCalledWith('img/p.png', 'guides/intro.md');
      expect(root.querySelector('img')?.getAttribute('src')).toBe('/assets/p.png');
      expect(root.querySelector('img')?.alt).toBe('p');
    });

    it('drops the image when the resolver returns null', async () => {
      host.assetResolver.set(() => null);
      const root = await render('a ![p](img/p.png) b');
      expect(root.querySelector('img')).toBeNull();
    });

    it('drops an image whose resolved URL is unsafe', async () => {
      host.assetResolver.set(() => 'data:image/svg+xml,<svg onload=alert(1)>');
      const root = await render('a ![p](img/p.png) b');
      expect(root.querySelector('img')).toBeNull();
    });

    it('never hands an unsafe src to the resolver', async () => {
      const resolver = jasmine.createSpy<AssetResolver>('assetResolver').and.returnValue('/x.png');
      host.assetResolver.set(resolver);
      await render('![a](javascript:alert(1)) ![b](data:image/png;base64,AA==) ![c](ok.png)', 'img');
      expect(resolver.calls.allArgs().map(args => args[0])).toEqual(['ok.png']);
    });
  });

  describe('defaults, without host resolvers', () => {
    it('keeps http(s) and mailto links external', async () => {
      const root = await render('[a](https://example.com/) [m](mailto:a@example.com)');
      expect(Array.from(root.querySelectorAll('a')).map(a => [a.getAttribute('href'), a.target]))
        .toEqual([['https://example.com/', '_blank'], ['mailto:a@example.com', '_blank']]);
    });

    it('renders relative links as text', async () => {
      const root = await render('[rel](b.md) [abs](/b.md)');
      expect(root.querySelector('a')).toBeNull();
      expect(root.textContent).toContain('rel');
    });


    it('loads no images', async () => {
      const root = await render('a ![p](https://example.com/p.png) ![q](q.png) b');
      expect(root.querySelector('img')).toBeNull();
    });
  });
});

function depth(node: DlNode): number {
  let max = 0;
  const stack: [DlNode, number][] = [[node, 1]];
  while (stack.length) {
    const [n, d] = stack.pop()!;
    max = Math.max(max, d);
    for (const c of n.children ?? []) stack.push([c, d + 1]);
  }
  return max;
}

describe('DocRendererComponent on hostile nesting', () => {
  beforeEach(() => {
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  it('caps 3000 nested blockquotes at 32 levels and keeps the text', async () => {
    const root = await render('>'.repeat(3000) + ' deep text', 'blockquote');
    expect(root.querySelectorAll('blockquote').length).toBeLessThanOrEqual(32);
    expect(root.textContent).toContain('deep text');
    expect(host.errors).toEqual([]);
  });

  it('caps deeply nested lists and keeps the text', async () => {
    const root = await render('- '.repeat(500) + 'leaf', 'li');
    expect(root.querySelectorAll('ul').length).toBeLessThanOrEqual(32);
    expect(root.textContent).toContain('leaf');
  });
});

describe('DocRendererComponent when conversion fails', () => {
  const failure = new Error('conversion failed');
  let handled: unknown[];

  beforeEach(() => {
    handled = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: DOC_CONVERTER, useValue: (md: string) => md.startsWith('fail') ? Promise.reject(failure) : markdownToDocLang(md) },
        { provide: ErrorHandler, useValue: { handleError: (e: unknown) => handled.push(e) } },
      ],
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
  });

  it('clears the previous document, shows an error state, emits error and reports it', async () => {
    const root = await render('# Before');
    await render('fail now', '.grovemd-error');
    expect(root.querySelector('h1')).toBeNull();
    expect(root.querySelector('.grovemd-error')?.getAttribute('role')).toBe('alert');
    expect(host.errors).toEqual([failure]);
    expect(handled).toEqual([failure]);
  });

  it('recovers on the next document', async () => {
    await render('fail now', '.grovemd-error');
    const root = await render('# After', 'h1');
    expect(root.querySelector('.grovemd-error')).toBeNull();
  });
});

describe('DocRendererComponent while a new document converts', () => {
  let release: (doc: Awaited<ReturnType<typeof markdownToDocLang>>) => void;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [{
        provide: DOC_CONVERTER,
        useValue: (md: string) => md === 'slow'
          ? new Promise(resolve => { release = resolve; })
          : markdownToDocLang(md),
      }],
    });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    host.linkResolver.set((href, docPath) => internal(`${docPath}/${href}`));
  });

  it('keeps the shown document\'s links on its own docPath until the new one lands', async () => {
    host.docPath.set('one.md');
    const root = await render('[a](b.md)');
    host.docPath.set('two.md');
    host.markdown.set('slow');
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve, 20));
    fixture.detectChanges();
    expect(root.querySelector('a')?.getAttribute('href')).toBe('/app/one.md/b.md');

    release(await markdownToDocLang('[c](d.md)'));
    await new Promise(resolve => setTimeout(resolve, 20));
    fixture.detectChanges();
    expect(root.querySelector('a')?.getAttribute('href')).toBe('/app/two.md/d.md');
  });
});

describe('markdownToDocLang', () => {
  it('caps nesting at 32 levels, flattening the rest into plain blocks', async () => {
    const node = await markdownToDocLang('>'.repeat(3000) + ' deep text\n\n' + '- '.repeat(500) + 'leaf');
    expect(depth(node)).toBeLessThanOrEqual(34);
    expect(JSON.stringify(node)).toContain('deep text');
    expect(JSON.stringify(node)).toContain('leaf');
  });

  it('parses, simplifies and gives headings their slug ids', async () => {
    const node = await markdownToDocLang('# Title\n\nSome **bold**.');
    expect(node.children?.[0]).toEqual(jasmine.objectContaining({ type: 'h', level: 1, id: 'title' }));
    expect(node.children?.[1]).toEqual({
      type: 'p',
      children: [{ text: 'Some ' }, { text: 'bold', bold: true }, { text: '.' }],
    });
  });
});
