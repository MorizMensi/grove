import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type { Command } from '../../core/shortcuts/command';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
import { ShortcutService } from '../../core/shortcuts/shortcut.service';
import { formatBindingForDisplay } from '../../core/shortcuts/binding-utils';
import { CommandPaletteService } from './command-palette.service';

/**
 * Cmd/Ctrl+K command palette. Lists every registered command whose
 * `when()` predicate currently passes, with fuzzy-friendly substring
 * filtering and keyboard navigation. Mounted once at the app root via
 * `AppComponent` and toggled through `CommandPaletteService`.
 *
 * A11y: combobox + listbox pattern, focus restored to the previously
 * focused element on close, `role="dialog"` with `aria-modal`.
 */
@Component({
  selector: 'app-command-palette',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './command-palette.component.html',
  styleUrl: './command-palette.component.scss',
})
export class CommandPaletteComponent implements AfterViewInit {
  private readonly palette = inject(CommandPaletteService);
  private readonly registry = inject(CommandRegistryService);
  private readonly shortcuts = inject(ShortcutService);

  readonly open = this.palette.open;
  readonly query = signal('');
  readonly activeIndex = signal(0);
  readonly isMac = /Mac|iPhone|iPad|iPod/i.test(
    typeof navigator !== 'undefined' ? navigator.platform || navigator.userAgent : ''
  );

  /**
   * Visible commands. Recomputed on every signal read; cheap enough at
   * the ~20-command scale we expect. Excludes the palette toggle so
   * it doesn't show up in its own list.
   */
  readonly results = computed<Command[]>(() => {
    if (!this.open()) return [];
    const q = this.query().trim().toLowerCase();
    const all = this.registry
      .all()
      .filter((cmd) => cmd.id !== 'palette.open')
      .filter((cmd) => (cmd.when ? cmd.when() : true));
    if (!q) return [...all];
    return all.filter((cmd) => {
      const haystack = `${cmd.title} ${cmd.description ?? ''} ${cmd.category}`.toLowerCase();
      return haystack.includes(q);
    });
  });

  @ViewChild('input') inputRef?: ElementRef<HTMLInputElement>;
  @ViewChild('listbox') listboxRef?: ElementRef<HTMLElement>;

  private previouslyFocused: HTMLElement | null = null;

  constructor() {
    // Reset state when the palette opens or closes.
    effect(() => {
      const open = this.open();
      if (open) {
        this.previouslyFocused = document.activeElement as HTMLElement | null;
        this.query.set('');
        this.activeIndex.set(0);
        queueMicrotask(() => this.inputRef?.nativeElement.focus());
      } else if (this.previouslyFocused && document.body.contains(this.previouslyFocused)) {
        this.previouslyFocused.focus();
        this.previouslyFocused = null;
      }
    });

    // Keep the active index inside the visible-results window when the
    // filter narrows the list. The write happens inside `untracked` so
    // the effect tracks `results()` (its real dependency) but does not
    // re-trigger itself by reading + writing `activeIndex` in the same
    // reactive scope (NG0600).
    effect(() => {
      const max = Math.max(0, this.results().length - 1);
      untracked(() => {
        if (this.activeIndex() > max) {
          this.activeIndex.set(max);
        }
      });
    });
  }

  ngAfterViewInit(): void {
    /* focus is handled by the open-effect to also cover re-opens */
  }

  bindingFor(cmd: Command): string {
    return formatBindingForDisplay(this.shortcuts.getBinding(cmd.id), this.isMac);
  }

  trackById(_i: number, cmd: Command): string {
    return cmd.id;
  }

  onQueryInput(value: string): void {
    this.query.set(value);
    this.activeIndex.set(0);
  }

  onMouseEnter(i: number): void {
    this.activeIndex.set(i);
  }

  onItemClick(cmd: Command): void {
    this.runCommand(cmd);
  }

  close(): void {
    this.palette.hide();
  }

  onBackdrop(): void {
    this.close();
  }

  /**
   * Keyboard handling lives on the host so it works regardless of
   * focus position inside the palette. Escape and arrow keys never
   * leak to the global dispatcher because we stop propagation.
   */
  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (!this.open()) return;
    const results = this.results();
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.stopPropagation();
      if (results.length === 0) return;
      this.activeIndex.update((i) => (i + 1) % results.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      event.stopPropagation();
      if (results.length === 0) return;
      this.activeIndex.update((i) => (i - 1 + results.length) % results.length);
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const cmd = results[this.activeIndex()];
      if (cmd) {
        this.runCommand(cmd);
      }
      return;
    }
  }

  private runCommand(cmd: Command): void {
    this.close();
    void cmd.run();
  }
}
