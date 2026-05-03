import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import type { Command } from '../../core/shortcuts/command';
import { formatBindingForDisplay } from '../../core/shortcuts/binding-utils';
import { ShortcutService } from '../../core/shortcuts/shortcut.service';
import { ShortcutCaptureService } from '../shortcut-capture/shortcut-capture.service';

/**
 * One row of the registry-driven help overlay. Renders the command's
 * title, description, and current binding plus reset/edit affordances.
 *
 * Read-only rows (CodeMirror keys, focus-dependent sidebar keys)
 * render the binding without edit / reset controls.
 *
 * Clicking the pencil hands off to `ShortcutCaptureService` which
 * opens the centered rebind popup. The popup owns key capture,
 * conflict UX, and persistence — the row is intentionally dumb.
 */
@Component({
  selector: 'grove-shortcut-edit-row',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shortcut-edit-row.component.html',
  styleUrl: './shortcut-edit-row.component.scss',
})
export class ShortcutEditRowComponent {
  private readonly shortcuts = inject(ShortcutService);
  private readonly capture = inject(ShortcutCaptureService);

  readonly command = input.required<Command>();
  readonly isMac = input<boolean>(false);

  readonly currentBinding = computed(() =>
    formatBindingForDisplay(this.shortcuts.getBinding(this.command().id), this.isMac())
  );
  readonly isCustom = computed(() => this.shortcuts.isCustom(this.command().id));

  startEdit(): void {
    if (this.command().readonly) return;
    this.capture.show(this.command().id);
  }

  resetBinding(): void {
    this.shortcuts.resetBinding(this.command().id);
  }
}
