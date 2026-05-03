import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HelpDialogComponent } from './help-dialog.component';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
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

describe('HelpDialogComponent', () => {
  let fixture: ComponentFixture<HelpDialogComponent>;
  let component: HelpDialogComponent;
  const closes: number[] = [];

  function setup(commands: Command[] = []) {
    closes.length = 0;
    TestBed.configureTestingModule({ imports: [HelpDialogComponent] });
    const registry = TestBed.inject(CommandRegistryService);
    registry.clear();
    if (commands.length > 0) registry.register(commands);
    fixture = TestBed.createComponent(HelpDialogComponent);
    component = fixture.componentInstance;
    component.closed.subscribe(() => closes.push(1));
    fixture.detectChanges();
  }

  afterEach(() => fixture?.destroy());

  it('renders the heading', () => {
    setup();
    const dialog = fixture.nativeElement.querySelector('.modal-dialog') as HTMLElement;
    expect(dialog.querySelector('.title')?.textContent).toContain('Keyboard shortcuts');
  });

  it('renders one section per category, ordered View → File → Sidebar → Editor', () => {
    setup([
      cmd({ id: 'a', title: 'A', category: 'Editor' }),
      cmd({ id: 'b', title: 'B', category: 'View' }),
      cmd({ id: 'c', title: 'C', category: 'File' }),
      cmd({ id: 'd', title: 'D', category: 'Sidebar' }),
    ]);
    const sections = Array.from(
      fixture.nativeElement.querySelectorAll('.group-title') as NodeListOf<HTMLElement>
    ).map((s) => s.textContent?.trim());
    expect(sections).toEqual(['View', 'File', 'Sidebar', 'Editor']);
  });

  it('renders one row per registered command', () => {
    setup([
      cmd({ id: 'a', title: 'Alpha', defaultBinding: 'Alt+A' }),
      cmd({ id: 'b', title: 'Bravo', defaultBinding: 'Alt+B' }),
    ]);
    const rows = fixture.nativeElement.querySelectorAll('grove-shortcut-edit-row');
    expect(rows.length).toBe(2);
  });

  it('shows an empty hint when no commands are registered', () => {
    setup();
    expect((fixture.nativeElement as HTMLElement).querySelector('.empty')).not.toBeNull();
  });

  it('clicking the close button emits closed', () => {
    setup();
    const close = fixture.nativeElement.querySelector('.close') as HTMLButtonElement;
    close.click();
    expect(closes.length).toBe(1);
  });

  it('clicking the backdrop emits closed', () => {
    setup();
    const backdrop = fixture.nativeElement.querySelector('.modal-backdrop') as HTMLElement;
    backdrop.click();
    expect(closes.length).toBe(1);
  });

  it('clicking the dialog body does not emit closed', () => {
    setup();
    const dialog = fixture.nativeElement.querySelector('.modal-dialog') as HTMLElement;
    dialog.click();
    expect(closes.length).toBe(0);
  });

  it('Escape emits closed', () => {
    setup();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    expect(closes.length).toBe(1);
  });

  it('hides the palette.open command from the overlay', () => {
    setup([
      cmd({ id: 'palette.open', title: 'Open command palette', defaultBinding: 'Mod+K' }),
      cmd({ id: 'view.zen', title: 'Toggle Zen', defaultBinding: 'Alt+Z' }),
    ]);
    const titles = Array.from(
      fixture.nativeElement.querySelectorAll(
        'grove-shortcut-edit-row .title'
      ) as NodeListOf<HTMLElement>
    ).map((el) => el.textContent?.trim());
    expect(titles).toEqual(['Toggle Zen']);
  });
});
