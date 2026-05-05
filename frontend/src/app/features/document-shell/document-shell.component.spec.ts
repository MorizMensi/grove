import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { EMPTY, of, throwError } from 'rxjs';

import { DocumentShellComponent } from './document-shell.component';
import { CapabilitiesService } from '../../core/services/capabilities.service';
import { DocumentService } from '../../core/services/document.service';
import { LiveRegionService } from '../../shared/live-region/live-region.service';
import { DialogService } from '../../shared/confirm-dialog/dialog.service';
import { ShortcutService } from '../../core/shortcuts/shortcut.service';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';

function setup(opts: { editsEnabled: boolean, saveFile?: any, getRawFile?: any, confirm?: any, announce?: any } = { editsEnabled: false }) {
  const capStub = {
    capabilities: signal({
      platform: 'darwin',
      supports: {
        terminal: true,
        claude: true,
        edits: opts.editsEnabled,
        gitCommit: false,
        chat: false,
      },
    }),
  };
  const documentServiceStub = {
    siteName: signal('Test Site'),
    listDirectory: () => of({ entries: [] }),
    getRawFile: opts.getRawFile ?? (() => of({ content: '', mtime: 0 })),
    saveFile: opts.saveFile ?? (() => EMPTY),
  };
  const dialogStub = { confirm: opts.confirm ?? (() => Promise.resolve('cancel')) };
  const liveStub = { announce: opts.announce ?? (() => undefined) };
  const routeStub = {
    url: EMPTY,
    snapshot: { queryParamMap: { get: () => null } },
  };

  TestBed.configureTestingModule({
    imports: [DocumentShellComponent],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: ActivatedRoute, useValue: routeStub },
      { provide: CapabilitiesService, useValue: capStub },
      { provide: DocumentService, useValue: documentServiceStub },
      { provide: DialogService, useValue: dialogStub },
      { provide: LiveRegionService, useValue: liveStub },
    ],
  });
  // Reset cross-test registry state so commands from other component
  // tests don't bleed in.
  TestBed.inject(CommandRegistryService).clear();
  const fixture = TestBed.createComponent(DocumentShellComponent);
  // Trigger ngOnInit so the shell registers its commands with the
  // ShortcutService. The route stub yields EMPTY so the subscription
  // chain has nothing to do.
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance };
}

/**
 * Focused spec for the global keyboard shortcuts the shell registers
 * with the central command registry. We invoke the dispatcher
 * directly (rather than relying on the document listener attached at
 * `AppComponent`) so behavior is testable without bootstrapping the
 * whole app.
 */
describe('DocumentShellComponent — global keyboard shortcuts', () => {

  function dispatch(_component: DocumentShellComponent, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
    TestBed.inject(ShortcutService).dispatch(event);
    return event;
  }

  it('Alt+Z toggles zenMode regardless of edit capability', () => {
    const { component } = setup({ editsEnabled: false });
    expect(component.zenMode()).toBeFalse();

    dispatch(component, { altKey: true, code: 'KeyZ', key: 'z' });
    expect(component.zenMode()).toBeTrue();

    dispatch(component, { altKey: true, code: 'KeyZ', key: 'z' });
    expect(component.zenMode()).toBeFalse();
  });

  it('Option+Z fires when macOS produces Ω (event.key) but event.code is still KeyZ', () => {
    const { component } = setup({ editsEnabled: true });
    dispatch(component, { altKey: true, code: 'KeyZ', key: 'Ω' });
    expect(component.zenMode()).toBeTrue();
  });

  it('Option+Z still fires on layouts where event.code differs but event.key resolves to Ω', () => {
    const { component } = setup({ editsEnabled: true });
    dispatch(component, { altKey: true, code: '', key: 'Ω' });
    expect(component.zenMode()).toBeTrue();
  });

  it('Alt+Z calls preventDefault', () => {
    const { component } = setup({ editsEnabled: true });
    const event = dispatch(component, { altKey: true, code: 'KeyZ' });
    expect(event.defaultPrevented).toBeTrue();
  });

  it('Alt+Z is a no-op when meta or ctrl is also held', () => {
    const { component } = setup({ editsEnabled: true });
    dispatch(component, { altKey: true, metaKey: true, code: 'KeyZ' });
    expect(component.zenMode()).toBeFalse();

    dispatch(component, { altKey: true, ctrlKey: true, code: 'KeyZ' });
    expect(component.zenMode()).toBeFalse();
  });

  it('Cmd+E calls togglePencil for an editable file when edits allowed', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'file';
    component.extension.set('md');
    spyOn(component, 'togglePencil');

    const event = dispatch(component, { metaKey: true, code: 'KeyE', key: 'e' });

    expect(component.togglePencil).toHaveBeenCalled();
    expect(event.defaultPrevented).toBeTrue();
  });

  it('Ctrl+E calls togglePencil (non-mac path)', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'file';
    component.extension.set('md');
    spyOn(component, 'togglePencil');

    dispatch(component, { ctrlKey: true, code: 'KeyE', key: 'e' });

    expect(component.togglePencil).toHaveBeenCalled();
  });

  it('Cmd+E is a no-op when edits are disabled', () => {
    const { component } = setup({ editsEnabled: false });
    component.mode = 'file';
    component.extension.set('md');
    spyOn(component, 'togglePencil');

    dispatch(component, { metaKey: true, code: 'KeyE', key: 'e' });

    expect(component.togglePencil).not.toHaveBeenCalled();
  });

  it('Cmd+E is a no-op for a non-editable file extension', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'file';
    component.extension.set('png');
    spyOn(component, 'togglePencil');

    dispatch(component, { metaKey: true, code: 'KeyE', key: 'e' });

    expect(component.togglePencil).not.toHaveBeenCalled();
  });

  it('Cmd+E is a no-op in directory mode', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'directory';
    spyOn(component, 'togglePencil');

    dispatch(component, { metaKey: true, code: 'KeyE', key: 'e' });

    expect(component.togglePencil).not.toHaveBeenCalled();
  });

  it('`?` opens the help overlay when no input is focused', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'file';
    expect(component.helpOpen()).toBeFalse();

    const event = dispatch(component, { key: '?' });

    expect(component.helpOpen()).toBeTrue();
    expect(event.defaultPrevented).toBeTrue();
  });

  it('`?` toggles the help overlay closed if it is already open', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'file';
    component.openHelp();

    dispatch(component, { key: '?' });

    expect(component.helpOpen()).toBeFalse();
  });

  it('`?` is a no-op while editing (so the literal character is typed)', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'file-edit';

    dispatch(component, { key: '?' });

    expect(component.helpOpen()).toBeFalse();
  });

  it('`?` is a no-op when an input has focus', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'file';

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    expect(document.activeElement).toBe(input);

    const event = new KeyboardEvent('keydown', { key: '?', cancelable: true });
    TestBed.inject(ShortcutService).dispatch(event);

    expect(component.helpOpen()).toBeFalse();
    document.body.removeChild(input);
  });

  it('closeHelp() flips helpOpen back to false', () => {
    const { component } = setup({ editsEnabled: true });
    component.openHelp();
    expect(component.helpOpen()).toBeTrue();
    component.closeHelp();
    expect(component.helpOpen()).toBeFalse();
  });
});

describe('DocumentShellComponent — save flow', () => {
  it('Save in unsaved-changes dialog calls saveService.save with effectivePath, not currentPath', async () => {
    const saveFileSpy = jasmine.createSpy('saveFile').and.returnValue(of({ mtime: 2 }));
    const { component } = setup({
      editsEnabled: true,
      saveFile: saveFileSpy,
      confirm: () => Promise.resolve('save'),
    });
    component.mode = 'file-edit';
    component.extension.set('');
    component.currentPath.set('how-it-works');
    component.editBuffer.set('hello');
    // Seed saveService so save() proceeds.
    const saveService = (component as any).saveService;
    saveService.reset(1);
    saveService.markDirty(true);

    await component.canDeactivate();

    expect(saveFileSpy).toHaveBeenCalled();
    expect(saveFileSpy.calls.first().args[0]).toBe('how-it-works.md');
  });

  it('reloadAfterConflict updates this.markdown', () => {
    const { component } = setup({
      editsEnabled: true,
      getRawFile: () => of({ content: 'fresh', mtime: 99 }),
    });
    component.mode = 'file-edit';
    component.extension.set('');
    component.currentPath.set('how-it-works');
    component.markdown = 'stale';

    component.reloadAfterConflict();

    expect(component.markdown).toBe('fresh');
  });

  it('reloadAfterConflict announces on error', () => {
    const announceSpy = jasmine.createSpy('announce');
    const { component } = setup({
      editsEnabled: true,
      getRawFile: () => throwError(() => new Error('boom')),
      announce: announceSpy,
    });
    component.mode = 'file-edit';
    component.extension.set('');
    component.currentPath.set('how-it-works');

    component.reloadAfterConflict();

    expect(announceSpy).toHaveBeenCalledWith('Could not reload from disk');
  });
});

describe('DocumentShellComponent — onFileCreated routing', () => {
  it('routes a newly-created markdown file to the stem-only URL with no query params', () => {
    const { component } = setup();
    const router = TestBed.inject(Router);
    const navSpy = spyOn(router, 'navigate').and.resolveTo(true);

    component.onFileCreated({ path: 'folder/sth.md' });

    expect(navSpy).toHaveBeenCalledWith(['/folder/sth'], undefined);
  });

  it('routes a newly-created markdown file at the root to /stem', () => {
    const { component } = setup();
    const router = TestBed.inject(Router);
    const navSpy = spyOn(router, 'navigate').and.resolveTo(true);

    component.onFileCreated({ path: 'sth.md' });

    expect(navSpy).toHaveBeenCalledWith(['/sth'], undefined);
  });

  it('routes a non-markdown file to /stem with ?extension=<ext>', () => {
    const { component } = setup();
    const router = TestBed.inject(Router);
    const navSpy = spyOn(router, 'navigate').and.resolveTo(true);

    component.onFileCreated({ path: 'folder/pic.png' });

    expect(navSpy).toHaveBeenCalledWith(['/folder/pic'], { queryParams: { extension: 'png' } });
  });
});
