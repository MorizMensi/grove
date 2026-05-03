import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ViewChild,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import type { Command } from '../../core/shortcuts/command';
import {
  bindingFromEvent,
  formatBindingForDisplay,
} from '../../core/shortcuts/binding-utils';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
import { ShortcutService } from '../../core/shortcuts/shortcut.service';

/**
 * One row of the registry-driven help overlay. Renders the command's
 * title, description, and current binding; clicking the pencil enters
 * "capture" mode where the next keystroke becomes the new binding.
 * Conflicts surface inline with an Override button that clears the
 * other command's binding before applying this one.
 *
 * Read-only rows (CodeMirror keys, focus-dependent sidebar keys)
 * render the binding without edit / reset controls.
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
  private readonly registry = inject(CommandRegistryService);

  readonly command = input.required<Command>();
  readonly isMac = input<boolean>(false);

  readonly capturing = signal(false);
  readonly stagedBinding = signal<string>('');
  readonly conflictId = signal<string | null>(null);

  readonly currentBinding = computed(() =>
    formatBindingForDisplay(this.shortcuts.getBinding(this.command().id), this.isMac())
  );
  readonly stagedDisplay = computed(() =>
    formatBindingForDisplay(this.stagedBinding(), this.isMac())
  );
  readonly conflictTitle = computed(() => {
    const id = this.conflictId();
    if (!id) return null;
    return this.registry.byId(id)?.title ?? id;
  });
  readonly isCustom = computed(() => this.shortcuts.isCustom(this.command().id));

  @ViewChild('captureInput') captureInput?: ElementRef<HTMLInputElement>;

  startCapture(): void {
    if (this.command().readonly) return;
    this.capturing.set(true);
    this.stagedBinding.set('');
    this.conflictId.set(null);
    // Two animation frames: queueMicrotask (and setTimeout(0)) can both
    // fire before Angular's signal-driven CD has rendered the capture
    // input and populated the @ViewChild — leaving focus on the pencil
    // button, where keystrokes leak to the global dispatcher instead of
    // staging a new binding. Mirrors the fix in FileSidebar.beginCreate.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => this.captureInput?.nativeElement.focus())
    );
  }

  cancelCapture(): void {
    this.capturing.set(false);
    this.stagedBinding.set('');
    this.conflictId.set(null);
  }

  /** Capture-mode keydown: stage the binding without committing. */
  onCaptureKeydown(event: KeyboardEvent): void {
    event.preventDefault();
    event.stopPropagation();

    if (event.key === 'Escape') {
      this.cancelCapture();
      return;
    }
    if (event.key === 'Enter' && this.stagedBinding()) {
      this.commitStaged(false);
      return;
    }

    const binding = bindingFromEvent(event);
    if (!binding) return;
    this.stagedBinding.set(binding);
    this.conflictId.set(this.shortcuts.wouldConflict(this.command().id, binding));
  }

  /** Commit the staged binding, optionally clearing the conflicting one. */
  commitStaged(override: boolean): void {
    const binding = this.stagedBinding();
    if (!binding) return;
    if (override && this.conflictId()) {
      this.shortcuts.clearBinding(this.conflictId()!);
    }
    const result = this.shortcuts.setBinding(this.command().id, binding);
    if (result.ok) {
      this.cancelCapture();
    } else {
      this.conflictId.set(result.conflictId ?? null);
    }
  }

  resetBinding(): void {
    this.shortcuts.resetBinding(this.command().id);
  }
}
