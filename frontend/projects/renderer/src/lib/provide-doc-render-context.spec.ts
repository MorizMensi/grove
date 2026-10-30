import { InjectionToken, inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideDocRenderContext } from 'grovemd-renderer';
import { DlNodeComponent } from 'grovemd-renderer/editor';

describe('provideDocRenderContext', () => {
  function renderLink(): HTMLElement {
    const fixture = TestBed.createComponent(DlNodeComponent);
    fixture.componentRef.setInput('node', { type: 'p', children: [{ text: 'a', link: 'b.md' }, { type: 'img', src: 'p.png' }] });
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('fills in the defaults for members the host leaves out', () => {
    TestBed.configureTestingModule({
      providers: [provideDocRenderContext({
        docPath: () => 'guide/intro.md',
        linkResolver: () => (href, docPath) => ({ kind: 'internal', href: `/${docPath}/${href}`, route: href }),
      })],
    });
    const root = renderLink();
    expect(root.querySelector('a')?.getAttribute('href')).toBe('/guide/intro.md/b.md');
    expect(root.querySelector('img')).toBeNull();
  });

  it('keeps the default for a member given as undefined', () => {
    TestBed.configureTestingModule({
      providers: [provideDocRenderContext(() => ({
        docPath: undefined,
        linkResolver: () => (href, docPath) => ({ kind: 'internal', href: `[${docPath}]${href}`, route: href }),
        assetResolver: undefined,
      }))],
    });
    const root = renderLink();
    expect(root.querySelector('a')?.getAttribute('href')).toBe('[]b.md');
    expect(root.querySelector('img')).toBeNull();
  });

  it('takes a factory that runs in an injection context', () => {
    const BASE = new InjectionToken<string>('BASE');
    TestBed.configureTestingModule({
      providers: [
        { provide: BASE, useValue: '/from-di' },
        provideDocRenderContext(() => {
          const base = inject(BASE);
          return { assetResolver: () => src => `${base}/${src}` };
        }),
      ],
    });
    const root = renderLink();
    expect(root.querySelector('img')?.getAttribute('src')).toBe('/from-di/p.png');
    expect(root.querySelector('a')).toBeNull();
  });
});
