import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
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
import { ModalComponent } from '../modal/modal.component';
import { ShortcutCaptureService } from '../shortcut-capture/shortcut-capture.service';
import { CommandPaletteService } from './command-palette.service';

/**
 * Cmd/Ctrl+K command palette. Lists every registered command whose
 * `when()` predicate currently passes, with fuzzy-friendly substring
 * filtering and keyboard navigation. Mounted once at the app root via
 * `AppComponent` and toggled through `CommandPaletteService`.
 *
 * A11y: combobox + listbox pattern; the surrounding `<grove-modal>`
 * owns focus restore, Esc/backdrop close, and the focus trap.
 */
@Component({
  selector: 'app-command-palette',
  standalone: true,
  imports: [ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './command-palette.component.html',
  styleUrl: './command-palette.component.scss',
})
export class CommandPaletteComponent {
  private readonly palette = inject(CommandPaletteService);
  private readonly registry = inject(CommandRegistryService);
  private readonly shortcuts = inject(ShortcutService);
  private readonly capture = inject(ShortcutCaptureService);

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

  /** True when Mod+K on the active row would open the rebind popup. */
  readonly canRebindActive = computed(() => {
    const cmd = this.results()[this.activeIndex()];
    return !!cmd && !cmd.readonly;
  });

  constructor() {
    // Reset filter + selection on every open. Focus is owned by the
    // surrounding <grove-modal> (auto-focuses the first focusable in
    // its dialog → the search input).
    effect(() => {
      if (this.open()) {
        this.query.set('');
        this.activeIndex.set(0);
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

  /**
   * Keyboard handling lives on the host so it works regardless of
   * focus position inside the palette. Esc + backdrop close are
   * owned by the surrounding `<grove-modal>`; the palette only
   * handles its list-navigation keys here. They stop propagation so
   * they never leak to the global dispatcher.
   */
  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (!this.open()) return;
    const results = this.results();
    // Mod+K on a highlighted, non-readonly command opens the rebind
    // popup. Mod+K on a readonly command (or with no active row) is a
    // silent no-op so the user doesn't get an unexplained close.
    const isModK =
      (event.metaKey || event.ctrlKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === 'k';
    if (isModK) {
      const active = results[this.activeIndex()];
      if (active && !active.readonly) {
        event.preventDefault();
        event.stopPropagation();
        this.close();
        this.capture.show(active.id);
      }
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
