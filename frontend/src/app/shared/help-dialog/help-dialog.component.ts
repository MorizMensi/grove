import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
} from '@angular/core';
import type { Command, CommandCategory } from '../../core/shortcuts/command';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
import { ModalComponent } from '../modal/modal.component';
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
 * handles delegating rebind to the central capture popup.
 *
 * Wraps its content in `<grove-modal>` so the backdrop, Esc/backdrop
 * close, focus trap, and focus restore live in one place shared with
 * the command palette and confirm dialog.
 */
@Component({
  selector: 'grove-help-dialog',
  standalone: true,
  imports: [ModalComponent, ShortcutEditRowComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './help-dialog.component.html',
  styleUrl: './help-dialog.component.scss',
})
export class HelpDialogComponent {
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

  trackByCategory(_i: number, g: Group): string {
    return g.category;
  }

  trackById(_i: number, cmd: Command): string {
    return cmd.id;
  }

  onClose(): void {
    this.closed.emit();
  }
}
