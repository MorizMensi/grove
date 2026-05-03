import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ShortcutEditRowComponent } from './shortcut-edit-row.component';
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

describe('ShortcutEditRowComponent', () => {
  let fixture: ComponentFixture<ShortcutEditRowComponent>;
  let registry: CommandRegistryService;
  let shortcuts: ShortcutService;

  beforeEach(() => {
    localStorage.removeItem('shortcutBindings');
    TestBed.configureTestingModule({ imports: [ShortcutEditRowComponent] });
    registry = TestBed.inject(CommandRegistryService);
    registry.clear();
  });

  function mount(target: Command, others: Command[] = []) {
    registry.register([target, ...others]);
    shortcuts = TestBed.inject(ShortcutService);
    fixture = TestBed.createComponent(ShortcutEditRowComponent);
    fixture.componentRef.setInput('command', target);
    fixture.detectChanges();
  }

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function clickEdit(): void {
    host().querySelector<HTMLButtonElement>('.edit')!.click();
    fixture.detectChanges();
  }

  function captureKey(init: KeyboardEventInit): void {
    const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
    fixture.componentInstance.onCaptureKeydown(event);
    fixture.detectChanges();
  }

  it('renders the title and current binding', () => {
    mount(cmd({ id: 'view.zen', title: 'Toggle Zen', defaultBinding: 'Alt+Z' }));
    expect(host().querySelector('.title')?.textContent).toContain('Toggle Zen');
    expect(host().querySelector('.binding')?.innerHTML).toContain('Z');
  });

  it('readonly commands hide edit and reset buttons', () => {
    mount(
      cmd({ id: 'editor.save', title: 'Save', defaultBinding: 'Mod+S', readonly: true })
    );
    expect(host().querySelector('.edit')).toBeNull();
    expect(host().querySelector('.reset')).toBeNull();
  });

  it('starts capture on edit click and commits on Enter', () => {
    mount(cmd({ id: 'view.zen', title: 'Zen', defaultBinding: 'Alt+Z' }));
    clickEdit();
    expect(host().querySelector('.capture-input')).not.toBeNull();
    captureKey({ altKey: true, code: 'KeyY', key: 'y' });
    expect(fixture.componentInstance.stagedBinding()).toBe('Alt+Y');
    captureKey({ key: 'Enter' });
    expect(shortcuts.getBinding('view.zen')).toBe('Alt+Y');
    expect(fixture.componentInstance.capturing()).toBeFalse();
  });

  it('Escape during capture cancels without committing', () => {
    mount(cmd({ id: 'view.zen', title: 'Zen', defaultBinding: 'Alt+Z' }));
    clickEdit();
    captureKey({ altKey: true, code: 'KeyY', key: 'y' });
    captureKey({ key: 'Escape' });
    expect(shortcuts.getBinding('view.zen')).toBe('Alt+Z');
    expect(fixture.componentInstance.capturing()).toBeFalse();
  });

  it('shows a conflict warning and lets the user override', () => {
    const target = cmd({ id: 'view.zen', title: 'Zen', defaultBinding: 'Alt+Z' });
    const other = cmd({ id: 'view.help', title: 'Help', defaultBinding: 'Alt+H' });
    mount(target, [other]);

    clickEdit();
    captureKey({ altKey: true, code: 'KeyH', key: 'h' });
    fixture.detectChanges();
    expect(fixture.componentInstance.conflictId()).toBe('view.help');
    expect(host().querySelector('.conflict')?.textContent).toContain('Help');

    host().querySelector<HTMLButtonElement>('.override')!.click();
    fixture.detectChanges();

    expect(shortcuts.getBinding('view.zen')).toBe('Alt+H');
    // The conflicting command was cleared, not reset to default.
    expect(shortcuts.getBinding('view.help')).toBe('');
    expect(fixture.componentInstance.capturing()).toBeFalse();
  });

  it('reset button drops the override and is hidden when no override exists', () => {
    mount(cmd({ id: 'view.zen', title: 'Zen', defaultBinding: 'Alt+Z' }));
    expect(host().querySelector('.reset')).toBeNull();

    shortcuts.setBinding('view.zen', 'Alt+Y');
    fixture.detectChanges();
    const reset = host().querySelector<HTMLButtonElement>('.reset');
    expect(reset).not.toBeNull();

    reset!.click();
    fixture.detectChanges();
    expect(shortcuts.getBinding('view.zen')).toBe('Alt+Z');
    expect(host().querySelector('.reset')).toBeNull();
  });
});
