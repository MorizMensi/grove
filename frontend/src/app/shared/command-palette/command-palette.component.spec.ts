import { ComponentFixture, TestBed } from '@angular/core/testing';
import { CommandPaletteComponent } from './command-palette.component';
import { CommandPaletteService } from './command-palette.service';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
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

describe('CommandPaletteComponent', () => {
  let fixture: ComponentFixture<CommandPaletteComponent>;
  let palette: CommandPaletteService;
  let registry: CommandRegistryService;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [CommandPaletteComponent] });
    palette = TestBed.inject(CommandPaletteService);
    registry = TestBed.inject(CommandRegistryService);
    registry.clear();
    fixture = TestBed.createComponent(CommandPaletteComponent);
    fixture.detectChanges();
  });

  function host(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function dispatchKey(key: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key, cancelable: true, bubbles: true });
    fixture.componentInstance.onKeydown(event);
    fixture.detectChanges();
    return event;
  }

  it('is hidden by default', () => {
    expect(host().querySelector('.modal-backdrop')).toBeNull();
  });

  it('renders the registered commands when open', () => {
    registry.register([
      cmd({ id: 'a', title: 'Alpha' }),
      cmd({ id: 'b', title: 'Bravo' }),
    ]);
    palette.show();
    fixture.detectChanges();
    const titles = Array.from(host().querySelectorAll('.title')).map(
      (el) => el.textContent
    );
    expect(titles).toEqual(['Alpha', 'Bravo']);
  });

  it('hides the palette.open command from its own list', () => {
    registry.register([
      cmd({ id: 'palette.open', title: 'Open command palette' }),
      cmd({ id: 'a', title: 'Alpha' }),
    ]);
    palette.show();
    fixture.detectChanges();
    const titles = Array.from(host().querySelectorAll('.title')).map(
      (el) => el.textContent
    );
    expect(titles).toEqual(['Alpha']);
  });

  it('filters by case-insensitive substring match across title/description/category', () => {
    registry.register([
      cmd({ id: 'a', title: 'Toggle Zen mode', description: 'Hide the chrome' }),
      cmd({ id: 'b', title: 'Open file', description: 'Pick from disk' }),
      cmd({ id: 'c', title: 'Help', description: 'Open shortcut help' }),
    ]);
    palette.show();
    fixture.detectChanges();
    fixture.componentInstance.onQueryInput('open');
    fixture.detectChanges();
    const titles = Array.from(host().querySelectorAll('.title')).map(
      (el) => el.textContent
    );
    expect(titles).toEqual(['Open file', 'Help']);
  });

  it('respects the when() predicate', () => {
    let ready = false;
    registry.register([
      cmd({ id: 'a', title: 'Alpha', when: () => ready }),
      cmd({ id: 'b', title: 'Bravo' }),
    ]);
    palette.show();
    fixture.detectChanges();
    expect(host().querySelectorAll('.title').length).toBe(1);
    ready = true;
    // Re-trigger by toggling the open state — `when` is read each time
    // results computes; flipping a tracked signal forces recomputation.
    palette.hide();
    palette.show();
    fixture.detectChanges();
    expect(host().querySelectorAll('.title').length).toBe(2);
  });

  it('Enter runs the active command and closes', () => {
    const run = jasmine.createSpy('run');
    registry.register([cmd({ id: 'a', title: 'Alpha', run })]);
    palette.show();
    fixture.detectChanges();
    dispatchKey('Enter');
    expect(run).toHaveBeenCalled();
    expect(palette.open()).toBeFalse();
  });

  it('ArrowDown / ArrowUp wrap around the list', () => {
    registry.register([
      cmd({ id: 'a', title: 'Alpha' }),
      cmd({ id: 'b', title: 'Bravo' }),
      cmd({ id: 'c', title: 'Charlie' }),
    ]);
    palette.show();
    fixture.detectChanges();
    expect(fixture.componentInstance.activeIndex()).toBe(0);
    dispatchKey('ArrowDown');
    expect(fixture.componentInstance.activeIndex()).toBe(1);
    dispatchKey('ArrowDown');
    dispatchKey('ArrowDown');
    expect(fixture.componentInstance.activeIndex()).toBe(0);
    dispatchKey('ArrowUp');
    expect(fixture.componentInstance.activeIndex()).toBe(2);
  });

  it('Escape closes the palette (handled by grove-modal at document level)', () => {
    palette.show();
    fixture.detectChanges();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    fixture.detectChanges();
    expect(palette.open()).toBeFalse();
  });

  it('shows an empty hint when no command matches the query', () => {
    registry.register([cmd({ id: 'a', title: 'Alpha' })]);
    palette.show();
    fixture.detectChanges();
    fixture.componentInstance.onQueryInput('zzzz');
    fixture.detectChanges();
    const empty = host().querySelector('.empty');
    expect(empty?.textContent).toContain('zzzz');
  });

  it('Mod+K on a non-readonly active command opens the rebind popup and closes the palette', () => {
    const captureSvc = TestBed.inject(ShortcutCaptureService);
    const showSpy = spyOn(captureSvc, 'show');
    registry.register([cmd({ id: 'view.zen', title: 'Zen' })]);
    palette.show();
    fixture.detectChanges();
    const event = new KeyboardEvent('keydown', {
      key: 'k', metaKey: true, cancelable: true, bubbles: true,
    });
    fixture.componentInstance.onKeydown(event);
    fixture.detectChanges();
    expect(showSpy).toHaveBeenCalledOnceWith('view.zen');
    expect(palette.open()).toBeFalse();
  });

  it('Mod+K on a readonly active command does not open the popup and keeps the palette open', () => {
    const captureSvc = TestBed.inject(ShortcutCaptureService);
    const showSpy = spyOn(captureSvc, 'show');
    registry.register([cmd({ id: 'editor.save', title: 'Save', readonly: true })]);
    palette.show();
    fixture.detectChanges();
    const event = new KeyboardEvent('keydown', {
      key: 'k', metaKey: true, cancelable: true, bubbles: true,
    });
    fixture.componentInstance.onKeydown(event);
    expect(showSpy).not.toHaveBeenCalled();
    expect(palette.open()).toBeTrue();
  });

  it('Mod+K with no results is a silent no-op', () => {
    const captureSvc = TestBed.inject(ShortcutCaptureService);
    const showSpy = spyOn(captureSvc, 'show');
    palette.show();
    fixture.detectChanges();
    fixture.componentInstance.onQueryInput('zzz');
    fixture.detectChanges();
    const event = new KeyboardEvent('keydown', {
      key: 'k', ctrlKey: true, cancelable: true, bubbles: true,
    });
    fixture.componentInstance.onKeydown(event);
    expect(showSpy).not.toHaveBeenCalled();
    expect(palette.open()).toBeTrue();
  });
});
