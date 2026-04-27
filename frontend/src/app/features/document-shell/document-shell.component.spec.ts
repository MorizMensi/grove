import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { EMPTY, of } from 'rxjs';

import { DocumentShellComponent } from './document-shell.component';
import { CapabilitiesService } from '../../core/services/capabilities.service';
import { DocumentService } from '../../core/services/document.service';
import { LiveRegionService } from '../../shared/live-region/live-region.service';
import { DialogService } from '../../shared/confirm-dialog/dialog.service';

/**
 * Focused spec for the global keyboard shortcuts wired into
 * `DocumentShellComponent.onGlobalKeydown`. The shell has many DI deps;
 * we stub the minimum surface so the component can be constructed and
 * the keydown handler exercised directly.
 */
describe('DocumentShellComponent — global keyboard shortcuts', () => {
  function setup(opts: { editsEnabled: boolean }) {
    const capStub = {
      capabilities: signal({
        platform: 'darwin',
        supports: {
          terminal: true,
          claude: true,
          edits: opts.editsEnabled,
          gitCommit: false,
        },
      }),
    };
    const documentServiceStub = {
      siteName: signal('Test Site'),
      listDirectory: () => of({ entries: [] }),
      getRawFile: () => of({ content: '', mtime: 0 }),
      saveFile: () => EMPTY,
    };
    const dialogStub = { confirm: () => Promise.resolve('cancel') };
    const liveStub = { announce: () => undefined };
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
    const fixture = TestBed.createComponent(DocumentShellComponent);
    // Don't trigger ngOnInit's subscription chain — we only want the
    // component instance for direct method calls.
    return { fixture, component: fixture.componentInstance };
  }

  function dispatch(component: DocumentShellComponent, init: KeyboardEventInit): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
    component.onGlobalKeydown(event);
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

  it('Alt+N is unaffected by Zen mode wiring (still creates files when edits allowed)', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'directory';
    spyOn(component, 'beginCreate');
    dispatch(component, { altKey: true, code: 'KeyN', key: 'n' });
    expect(component.beginCreate).toHaveBeenCalled();
  });

  it('Option+N fires on macOS when event.key is the dead-key tilde', () => {
    const { component } = setup({ editsEnabled: true });
    component.mode = 'directory';
    spyOn(component, 'beginCreate');
    dispatch(component, { altKey: true, code: 'KeyN', key: '˜' });
    expect(component.beginCreate).toHaveBeenCalled();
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
    const event = new KeyboardEvent('keydown', { key: '?', cancelable: true });
    Object.defineProperty(event, 'target', { value: input });
    component.onGlobalKeydown(event);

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
