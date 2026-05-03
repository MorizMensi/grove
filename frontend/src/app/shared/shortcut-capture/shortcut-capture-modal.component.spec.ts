import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ShortcutCaptureModalComponent } from './shortcut-capture-modal.component';
import { ShortcutCaptureService } from './shortcut-capture.service';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
import { ShortcutService } from '../../core/shortcuts/shortcut.service';
import type { Command } from '../../core/shortcuts/command';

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

describe('ShortcutCaptureModalComponent', () => {
  let fixture: ComponentFixture<ShortcutCaptureModalComponent>;
  let component: ShortcutCaptureModalComponent;
  let capture: ShortcutCaptureService;
  let registry: CommandRegistryService;
  let shortcuts: ShortcutService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ imports: [ShortcutCaptureModalComponent] });
    capture = TestBed.inject(ShortcutCaptureService);
    registry = TestBed.inject(CommandRegistryService);
    shortcuts = TestBed.inject(ShortcutService);
    registry.clear();
    fixture = TestBed.createComponent(ShortcutCaptureModalComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    capture.hide();
    fixture.destroy();
    localStorage.clear();
  });

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function captureField(): HTMLElement | null {
    return host().querySelector('[data-capture-field]');
  }

  function open(commandId: string): void {
    capture.show(commandId);
    fixture.detectChanges();
  }

  function dispatchKey(
    type: 'keydown' | 'keyup',
    init: KeyboardEventInit & { code?: string }
  ): void {
    const target = captureField();
    if (!target) throw new Error('capture field not in DOM');
    target.dispatchEvent(new KeyboardEvent(type, { ...init, bubbles: true }));
    fixture.detectChanges();
  }

  it('renders nothing when service is closed', () => {
    expect(host().querySelector('.modal-backdrop')).toBeNull();
  });

  it('renders the command title and current binding when open', () => {
    registry.register([cmd({ id: 'view.zen', title: 'Toggle Zen mode', defaultBinding: 'Alt+Z' })]);
    open('view.zen');
    const desc = host().querySelector('.description') as HTMLElement;
    expect(desc.textContent).toContain('Toggle Zen mode');
    expect(desc.querySelector('.inline-binding')?.innerHTML).toContain('bi-');
  });

  it('shows "No shortcut set" when the command has no current binding', () => {
    registry.register([cmd({ id: 'x', title: 'X', defaultBinding: null })]);
    open('x');
    const desc = host().querySelector('.description') as HTMLElement;
    expect(desc.textContent).toContain('No shortcut set.');
  });

  it('keydown stages the binding via bindingFromEvent', () => {
    registry.register([cmd({ id: 'x', title: 'X' })]);
    open('x');
    dispatchKey('keydown', { key: 'z', altKey: true, code: 'KeyZ' });
    expect(component.stagedBinding()).toBe('Alt+Z');
  });

  it('modifier-only keydown does not stage anything', () => {
    registry.register([cmd({ id: 'x', title: 'X' })]);
    open('x');
    dispatchKey('keydown', { key: 'Shift', shiftKey: true });
    expect(component.stagedBinding()).toBe('');
  });

  it('releasing the last key commits and closes', () => {
    registry.register([cmd({ id: 'x', title: 'X', defaultBinding: 'Alt+Z' })]);
    open('x');
    dispatchKey('keydown', { key: 'Shift', shiftKey: true });
    dispatchKey('keydown', { key: 'H', shiftKey: true, code: 'KeyH' });
    expect(component.stagedBinding()).toBe('Shift+H');
    expect(capture.open()).toBe('x'); // still open
    dispatchKey('keyup', { key: 'H' });
    expect(capture.open()).toBe('x'); // still open — Shift still held
    dispatchKey('keyup', { key: 'Shift' });
    expect(capture.open()).toBeNull(); // closed
    expect(shortcuts.getBinding('x')).toBe('Shift+H');
  });

  it('auto-repeat keydowns do not corrupt the staged set', () => {
    registry.register([cmd({ id: 'x', title: 'X' })]);
    open('x');
    dispatchKey('keydown', { key: 'Alt', altKey: true });
    dispatchKey('keydown', { key: 'z', altKey: true, code: 'KeyZ' });
    dispatchKey('keydown', { key: 'z', altKey: true, code: 'KeyZ' }); // auto-repeat
    dispatchKey('keydown', { key: 'z', altKey: true, code: 'KeyZ' }); // auto-repeat
    expect(component.stagedBinding()).toBe('Alt+Z');
    dispatchKey('keyup', { key: 'z' });
    expect(capture.open()).toBe('x'); // Alt still held
    dispatchKey('keyup', { key: 'Alt' });
    expect(shortcuts.getBinding('x')).toBe('Alt+Z');
    expect(capture.open()).toBeNull();
  });

  it('conflict prevents auto-commit and surfaces the conflicting title', () => {
    registry.register([
      cmd({ id: 'a', title: 'Alpha', defaultBinding: 'Alt+Z' }),
      cmd({ id: 'b', title: 'Bravo' }),
    ]);
    open('b');
    dispatchKey('keydown', { key: 'z', altKey: true, code: 'KeyZ' });
    dispatchKey('keyup', { key: 'z' });
    dispatchKey('keyup', { key: 'Alt' });
    expect(capture.open()).toBe('b'); // still open
    expect(component.conflictId()).toBe('a');
    const conflict = host().querySelector('.conflict') as HTMLElement;
    expect(conflict.textContent).toContain('Alpha');
  });

  it('Override commits the staged binding even when it conflicts', () => {
    registry.register([
      cmd({ id: 'a', title: 'Alpha', defaultBinding: 'Alt+Z' }),
      cmd({ id: 'b', title: 'Bravo' }),
    ]);
    open('b');
    dispatchKey('keydown', { key: 'z', altKey: true, code: 'KeyZ' });
    dispatchKey('keyup', { key: 'z' });
    dispatchKey('keyup', { key: 'Alt' });
    const override = host().querySelector('.override') as HTMLButtonElement;
    override.click();
    fixture.detectChanges();
    expect(capture.open()).toBeNull();
    expect(shortcuts.getBinding('b')).toBe('Alt+Z');
    expect(shortcuts.getBinding('a')).toBe(''); // cleared as part of override
  });

  it('Esc keydown inside the capture field cancels without applying', () => {
    registry.register([cmd({ id: 'x', title: 'X', defaultBinding: 'Alt+Z' })]);
    open('x');
    dispatchKey('keydown', { key: 'Escape' });
    expect(capture.open()).toBeNull();
    expect(shortcuts.getBinding('x')).toBe('Alt+Z'); // default unchanged
  });

  it('document-level Esc (handled by grove-modal) cancels without applying', () => {
    registry.register([cmd({ id: 'x', title: 'X', defaultBinding: 'Alt+Z' })]);
    open('x');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    fixture.detectChanges();
    expect(capture.open()).toBeNull();
    expect(shortcuts.getBinding('x')).toBe('Alt+Z');
  });

  it('clicking the backdrop cancels without applying', () => {
    registry.register([cmd({ id: 'x', title: 'X', defaultBinding: 'Alt+Z' })]);
    open('x');
    const backdrop = host().querySelector('.modal-backdrop') as HTMLElement;
    backdrop.click();
    fixture.detectChanges();
    expect(capture.open()).toBeNull();
    expect(shortcuts.getBinding('x')).toBe('Alt+Z');
  });

  it('resets staged state between consecutive opens', () => {
    registry.register([cmd({ id: 'x', title: 'X' })]);
    open('x');
    dispatchKey('keydown', { key: 'z', altKey: true, code: 'KeyZ' });
    expect(component.stagedBinding()).toBe('Alt+Z');
    capture.hide();
    fixture.detectChanges();
    open('x');
    expect(component.stagedBinding()).toBe('');
  });
});
