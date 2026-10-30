import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { EditorComponent } from './editor.component';

/**
 * The editor's block widgets render through Grove's render context, which
 * EditorComponent provides: links and images inside a widget resolve
 * against the routed document like they do in view mode.
 */

@Component({
  standalone: true,
  imports: [EditorComponent],
  template: `<grove-editor [content]="content" path="docs/guide.md"/>`,
})
class HostComponent {
  readonly content = 'intro\n\n| link | image |\n|---|---|\n| [o](other.md) | ![a](img/p.png) |\n\nafter\n';
}

describe('Editor block widgets under Grove\'s routes', () => {
  // CodeMirror re-measures the widget as it renders, which Chrome reports as a
  // ResizeObserver loop error that fails the spec. This spec checks URLs, not
  // layout, so CodeMirror gets an observer that never fires.
  const realObserver = window.ResizeObserver;
  beforeEach(() => {
    window.ResizeObserver = class {
      observe(): void { /* never fires */ }
      unobserve(): void { /* never fires */ }
      disconnect(): void { /* never fires */ }
    } as unknown as typeof ResizeObserver;
  });
  afterEach(() => { window.ResizeObserver = realObserver; });

  it('resolve links and images against the routed document', async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([{ path: '**', component: HostComponent }])],
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/docs/guide');
    const root = harness.routeNativeElement as HTMLElement;
    for (let i = 0; i < 300 && !root.querySelector('.cm-dl-widget img'); i++) {
      harness.detectChanges();
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const widget = root.querySelector('.cm-dl-widget')!;
    expect(widget.querySelector('a')?.getAttribute('href')).toBe('/docs/other');
    expect(widget.querySelector('img')?.getAttribute('src')).toBe('/_content/docs/img/p.png');
  });
});
