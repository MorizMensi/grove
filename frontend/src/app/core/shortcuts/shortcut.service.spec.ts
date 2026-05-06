import { TestBed } from '@angular/core/testing';
import type { Command } from './command';
import { CommandRegistryService } from './command-registry.service';
import { ShortcutService } from './shortcut.service';

const STORAGE_KEY = 'shortcutBindings';

function cmd(partial: Partial<Command> & Pick<Command, 'id'>): Command {
  return {
    title: partial.id,
    category: 'View',
    scopes: ['global'],
    defaultBinding: null,
    run: () => undefined,
    ...partial,
  };
}

describe('ShortcutService', () => {
  let registry: CommandRegistryService;
  let service: ShortcutService;

  beforeEach(() => {
    localStorage.removeItem(STORAGE_KEY);
    TestBed.configureTestingModule({
      providers: [CommandRegistryService, ShortcutService],
    });
    registry = TestBed.inject(CommandRegistryService);
  });

  function instantiate() {
    service = TestBed.inject(ShortcutService);
  }

  it('returns the default binding when nothing is overridden', () => {
    registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    instantiate();
    expect(service.getBinding('view.zen')).toBe('Alt+Z');
    expect(service.isCustom('view.zen')).toBeFalse();
  });

  it('persists overrides to localStorage and resolves them after reload', () => {
    registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    instantiate();
    expect(service.setBinding('view.zen', 'Alt+Y').ok).toBeTrue();
    expect(service.getBinding('view.zen')).toBe('Alt+Y');
    expect(service.isCustom('view.zen')).toBeTrue();
    expect(JSON.parse(localStorage.getItem(STORAGE_KEY)!)).toEqual({
      'view.zen': 'Alt+Y',
    });

    // New instance picks up the override from storage.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [CommandRegistryService, ShortcutService],
    });
    const registry2 = TestBed.inject(CommandRegistryService);
    registry2.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    const service2 = TestBed.inject(ShortcutService);
    expect(service2.getBinding('view.zen')).toBe('Alt+Y');
  });

  it('rejects conflicting bindings within overlapping scopes', () => {
    registry.register([
      cmd({ id: 'a', scopes: ['global'], defaultBinding: 'Alt+Z' }),
      cmd({ id: 'b', scopes: ['global'], defaultBinding: 'Alt+Y' }),
    ]);
    instantiate();
    const result = service.setBinding('b', 'Alt+Z');
    expect(result.ok).toBeFalse();
    expect(result.conflictId).toBe('a');
    expect(service.getBinding('b')).toBe('Alt+Y');
  });

  it('allows the same key in disjoint scopes', () => {
    registry.register([
      cmd({ id: 'sidebar.del', scopes: ['sidebar'], defaultBinding: 'Delete' }),
      cmd({ id: 'editor.del', scopes: ['editor'], defaultBinding: null }),
    ]);
    instantiate();
    expect(service.setBinding('editor.del', 'Delete').ok).toBeTrue();
    expect(service.getBinding('editor.del')).toBe('Delete');
  });

  it('resetBinding drops the override', () => {
    registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    instantiate();
    service.setBinding('view.zen', 'Alt+Y');
    expect(service.isCustom('view.zen')).toBeTrue();
    service.resetBinding('view.zen');
    expect(service.isCustom('view.zen')).toBeFalse();
    expect(service.getBinding('view.zen')).toBe('Alt+Z');
  });

  it('clearBinding records an explicit unbind (empty string)', () => {
    registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    instantiate();
    service.clearBinding('view.zen');
    expect(service.getBinding('view.zen')).toBe('');
    expect(service.isCustom('view.zen')).toBeTrue();
  });

  it('setting a binding equal to the default removes the override', () => {
    registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    instantiate();
    service.setBinding('view.zen', 'Alt+Y');
    expect(service.isCustom('view.zen')).toBeTrue();
    service.setBinding('view.zen', 'Alt+Z');
    expect(service.isCustom('view.zen')).toBeFalse();
  });

  it('normalizes input bindings before storing', () => {
    registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    instantiate();
    service.setBinding('view.zen', 'shift+alt+k');
    expect(service.getBinding('view.zen')).toBe('Alt+Shift+K');
  });

  it('resolveBinding maps a key to the command id within active scopes', () => {
    registry.register([
      cmd({ id: 'view.zen', scopes: ['global'], defaultBinding: 'Alt+Z' }),
      cmd({ id: 'sidebar.new', scopes: ['sidebar'], defaultBinding: 'Alt+N' }),
    ]);
    instantiate();
    expect(service.resolveBinding('Alt+Z', ['global'])).toBe('view.zen');
    expect(service.resolveBinding('Alt+N', ['global'])).toBeNull();
    expect(service.resolveBinding('Alt+N', ['global', 'sidebar'])).toBe(
      'sidebar.new'
    );
  });

  it('survives unparseable localStorage state without throwing', () => {
    localStorage.setItem(STORAGE_KEY, 'not-json{');
    registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    expect(() => instantiate()).not.toThrow();
    expect(service.getBinding('view.zen')).toBe('Alt+Z');
  });

  it('persistence is soft — write failures do not throw', () => {
    registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z' })]);
    instantiate();
    const original = Storage.prototype.setItem;
    spyOn(Storage.prototype, 'setItem').and.callFake(() => {
      throw new Error('quota');
    });
    expect(() => service.setBinding('view.zen', 'Alt+Y')).not.toThrow();
    // In-memory state still updated.
    expect(service.getBinding('view.zen')).toBe('Alt+Y');
    Storage.prototype.setItem = original;
  });

  describe('dispatch', () => {
    function makeKey(
      init: KeyboardEventInit & { code?: string; target?: EventTarget }
    ): KeyboardEvent {
      const { target, ...rest } = init;
      const event = new KeyboardEvent('keydown', { cancelable: true, ...rest });
      if (target) {
        Object.defineProperty(event, 'target', { value: target });
      }
      return event;
    }

    it('blocks bare-key bindings when the target is editable', () => {
      const run = jasmine.createSpy('run');
      registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z', run })]);
      instantiate();
      const input = document.createElement('input');
      document.body.appendChild(input);
      try {
        const event = makeKey({ key: 'z', altKey: true, code: 'KeyZ', target: input });
        expect(service.dispatch(event)).toBeFalse();
        expect(run).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBeFalse();
      } finally {
        input.remove();
      }
    });

    it('runs a Meta-modified command even when focus is in a contenteditable host', () => {
      const run = jasmine.createSpy('run');
      registry.register([
        cmd({ id: 'file.toggleEdit', defaultBinding: 'Mod+E', run }),
      ]);
      instantiate();
      const host = document.createElement('div');
      host.contentEditable = 'true';
      document.body.appendChild(host);
      try {
        const event = makeKey({ key: 'e', metaKey: true, code: 'KeyE', target: host });
        expect(service.dispatch(event)).toBeTrue();
        expect(run).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBeTrue();
      } finally {
        host.remove();
      }
    });

    it('runs a Ctrl-modified command even when focus is in an input', () => {
      const run = jasmine.createSpy('run');
      registry.register([
        cmd({ id: 'view.palette', defaultBinding: 'Mod+K', run }),
      ]);
      instantiate();
      const input = document.createElement('input');
      document.body.appendChild(input);
      try {
        const event = makeKey({ key: 'k', ctrlKey: true, code: 'KeyK', target: input });
        expect(service.dispatch(event)).toBeTrue();
        expect(run).toHaveBeenCalledTimes(1);
        expect(event.defaultPrevented).toBeTrue();
      } finally {
        input.remove();
      }
    });

    it('does not let Alt-only or Shift-only bindings escape editable targets', () => {
      const altRun = jasmine.createSpy('altRun');
      const shiftRun = jasmine.createSpy('shiftRun');
      registry.register([
        cmd({ id: 'view.alt', defaultBinding: 'Alt+Z', run: altRun }),
        cmd({ id: 'view.shift', defaultBinding: 'Shift+F10', run: shiftRun }),
      ]);
      instantiate();
      const input = document.createElement('input');
      document.body.appendChild(input);
      try {
        expect(
          service.dispatch(
            makeKey({ key: 'z', altKey: true, code: 'KeyZ', target: input })
          )
        ).toBeFalse();
        expect(
          service.dispatch(
            makeKey({ key: 'F10', shiftKey: true, target: input })
          )
        ).toBeFalse();
        expect(altRun).not.toHaveBeenCalled();
        expect(shiftRun).not.toHaveBeenCalled();
      } finally {
        input.remove();
      }
    });

    it('bails unconditionally on shortcut-capture surfaces, even for Mod-modified events', () => {
      const run = jasmine.createSpy('run');
      registry.register([
        cmd({ id: 'view.palette', defaultBinding: 'Mod+K', run }),
      ]);
      instantiate();
      const capture = document.createElement('div');
      capture.setAttribute('data-capture-field', '');
      document.body.appendChild(capture);
      try {
        const event = makeKey({ key: 'k', metaKey: true, code: 'KeyK', target: capture });
        expect(service.dispatch(event)).toBeFalse();
        expect(run).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBeFalse();
      } finally {
        capture.remove();
      }
    });

    it('skips readonly commands and leaves their bindings to native handlers', () => {
      const run = jasmine.createSpy('run');
      registry.register([
        cmd({ id: 'editor.save', defaultBinding: 'Mod+S', readonly: true, run }),
      ]);
      instantiate();
      const event = makeKey({ key: 's', metaKey: true, code: 'KeyS' });
      expect(service.dispatch(event)).toBeFalse();
      expect(run).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBeFalse();
    });

    it('runs a matching non-readonly command and preventDefaults the event', () => {
      const run = jasmine.createSpy('run');
      registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z', run })]);
      instantiate();
      const event = makeKey({ key: 'z', altKey: true, code: 'KeyZ' });
      expect(service.dispatch(event)).toBeTrue();
      expect(run).toHaveBeenCalledTimes(1);
      expect(event.defaultPrevented).toBeTrue();
    });

    it("falls through to the next matching command when an earlier one's when() returns false", () => {
      const runA = jasmine.createSpy('runA');
      const runB = jasmine.createSpy('runB');
      registry.register([
        cmd({ id: 'a', defaultBinding: 'Alt+Z', when: () => false, run: runA }),
        cmd({ id: 'b', defaultBinding: 'Alt+Z', run: runB }),
      ]);
      instantiate();
      const event = makeKey({ key: 'z', altKey: true, code: 'KeyZ' });
      expect(service.dispatch(event)).toBeTrue();
      expect(runA).not.toHaveBeenCalled();
      expect(runB).toHaveBeenCalledTimes(1);
    });

    it('returns false for modifier-only events', () => {
      const run = jasmine.createSpy('run');
      registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z', run })]);
      instantiate();
      const event = makeKey({ key: 'Shift', shiftKey: true });
      expect(service.dispatch(event)).toBeFalse();
      expect(run).not.toHaveBeenCalled();
    });

    it('attachGlobalListener is idempotent and the returned detach removes the listener', () => {
      const run = jasmine.createSpy('run');
      registry.register([cmd({ id: 'view.zen', defaultBinding: 'Alt+Z', run })]);
      instantiate();
      const target = document.createElement('div');
      document.body.appendChild(target);
      try {
        const detach = service.attachGlobalListener(target);
        service.attachGlobalListener(target); // second call is a no-op
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'z', altKey: true, code: 'KeyZ', cancelable: true })
        );
        expect(run).toHaveBeenCalledTimes(1);
        detach();
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'z', altKey: true, code: 'KeyZ', cancelable: true })
        );
        expect(run).toHaveBeenCalledTimes(1);
      } finally {
        target.remove();
      }
    });
  });
});
