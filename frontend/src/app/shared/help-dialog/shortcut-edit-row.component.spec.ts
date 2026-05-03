import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ShortcutEditRowComponent } from './shortcut-edit-row.component';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
import { ShortcutService } from '../../core/shortcuts/shortcut.service';
import { ShortcutCaptureService } from '../shortcut-capture/shortcut-capture.service';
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
  let capture: ShortcutCaptureService;

  beforeEach(() => {
    localStorage.removeItem('shortcutBindings');
    TestBed.configureTestingModule({ imports: [ShortcutEditRowComponent] });
    registry = TestBed.inject(CommandRegistryService);
    registry.clear();
  });

  function mount(target: Command, others: Command[] = []): void {
    registry.register([target, ...others]);
    shortcuts = TestBed.inject(ShortcutService);
    capture = TestBed.inject(ShortcutCaptureService);
    fixture = TestBed.createComponent(ShortcutEditRowComponent);
    fixture.componentRef.setInput('command', target);
    fixture.detectChanges();
  }

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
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

  it('clicking edit hands off to ShortcutCaptureService.show with the command id', () => {
    mount(cmd({ id: 'view.zen', title: 'Zen', defaultBinding: 'Alt+Z' }));
    const spy = spyOn(capture, 'show');
    host().querySelector<HTMLButtonElement>('.edit')!.click();
    expect(spy).toHaveBeenCalledOnceWith('view.zen');
  });

  it('clicking edit on a readonly row is a no-op (button is hidden anyway)', () => {
    // Belt-and-braces: the template hides .edit for readonly, but
    // startEdit() also bails for defense-in-depth.
    mount(cmd({ id: 'editor.save', title: 'Save', defaultBinding: 'Mod+S', readonly: true }));
    const spy = spyOn(capture, 'show');
    fixture.componentInstance.startEdit();
    expect(spy).not.toHaveBeenCalled();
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
