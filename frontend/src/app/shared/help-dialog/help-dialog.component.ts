import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  inject,
  output,
} from '@angular/core';
import type { Command, CommandCategory } from '../../core/shortcuts/command';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
import { ShortcutEditRowComponent } from './shortcut-edit-row.component';

let uid = 0;

interface Group {
  category: CommandCategory;
  commands: readonly Command[];
}

const CATEGORY_ORDER: readonly CommandCategory[] = [
  'View',
  'Navigation',
  'File',
  'Edit',
  'Sidebar',
  'Editor',
];

/**
 * Modal that lists keyboard shortcuts grouped by category. Sourced
 * directly from the central `CommandRegistryService` so help and
 * dispatcher stay in sync; the per-row `ShortcutEditRowComponent`
 * handles inline rebinding for non-readonly commands.
 *
 * Mirrors `ConfirmDialogComponent`'s structural conventions: backdrop
 * + dialog card, ARIA `role="dialog"` + `aria-modal="true"`,
 * escape-to-close, and a tab focus trap.
 */
@Component({
  selector: 'grove-help-dialog',
  standalone: true,
  imports: [ShortcutEditRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './help-dialog.component.html',
  styleUrl: './help-dialog.component.scss',
})
export class HelpDialogComponent implements AfterViewInit {
  private readonly registry = inject(CommandRegistryService);

  readonly closed = output<void>();

  readonly titleId = `help-title-${++uid}`;
  readonly isMac = /Mac|iPhone|iPad|iPod/i.test(
    typeof navigator !== 'undefined' ? navigator.platform || navigator.userAgent : ''
  );

  readonly groups = computed<Group[]>(() => {
    const byCategory = new Map<CommandCategory, Command[]>();
    for (const cmd of this.registry.commands()) {
      // Hide the palette toggle from the overlay: the palette is the
      // discovery surface for every command, so listing it inside its
      // own catalog is meta-confusing and adds no value.
      if (cmd.id === 'palette.open') continue;
      const list = byCategory.get(cmd.category) ?? [];
      list.push(cmd);
      byCategory.set(cmd.category, list);
    }
    return CATEGORY_ORDER.flatMap<Group>((category) => {
      const commands = byCategory.get(category);
      if (!commands || commands.length === 0) return [];
      return [{ category, commands }];
    });
  });

  @ViewChild('dialog', { static: true }) dialogRef!: ElementRef<HTMLElement>;
  @ViewChild('closeButton', { static: true }) closeRef!: ElementRef<HTMLButtonElement>;

  ngAfterViewInit(): void {
    queueMicrotask(() => this.closeRef.nativeElement.focus());
  }

  trackByCategory(_i: number, g: Group): string {
    return g.category;
  }

  trackById(_i: number, cmd: Command): string {
    return cmd.id;
  }

  onBackdrop(): void {
    this.closed.emit();
  }

  onClose(): void {
    this.closed.emit();
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEsc(event: KeyboardEvent): void {
    event.preventDefault();
    this.closed.emit();
  }

  @HostListener('document:keydown.tab', ['$event'])
  onTab(event: KeyboardEvent): void {
    const focusables = this.focusables();
    if (focusables.length === 0) { return; }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    } else if (active && !this.dialogRef.nativeElement.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(
      this.dialogRef.nativeElement.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    );
  }
}
