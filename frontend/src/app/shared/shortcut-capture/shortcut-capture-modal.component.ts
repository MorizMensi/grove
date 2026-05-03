import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import {
  bindingFromEvent,
  formatBindingForDisplay,
} from '../../core/shortcuts/binding-utils';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';
import { ShortcutService } from '../../core/shortcuts/shortcut.service';
import { ModalComponent } from '../modal/modal.component';
import { ShortcutCaptureService } from './shortcut-capture.service';

let uid = 0;

/**
 * Centered popup that records a new keyboard binding for the command
 * referenced by `ShortcutCaptureService.open`. Keys are tracked in a
 * pressed-set; the modal commits the staged binding (and closes) the
 * moment the user lifts every key — matching "Shift+H confirms as
 * soon as both keys are up".
 *
 * Conflicts suppress the auto-commit: the popup stays open, surfaces
 * the conflicting command's title, and waits for an explicit Override
 * click. Esc / backdrop / clicking the close affordance cancel
 * without applying.
 *
 * The capture field is a `<div role="textbox" tabindex="0"
 * data-capture-field>` rather than a real `<input>` because Bootstrap
 * Icons (`<i class="bi bi-…">`) cannot render inside an input's value.
 * The `data-capture-field` attribute opts the surface into
 * `isEditableTarget`, which makes the global ShortcutService bail on
 * keystrokes here so the dispatcher does not run while we capture.
 */
@Component({
  selector: 'grove-shortcut-capture-modal',
  standalone: true,
  imports: [ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shortcut-capture-modal.component.html',
  styleUrl: './shortcut-capture-modal.component.scss',
})
export class ShortcutCaptureModalComponent {
  private readonly capture = inject(ShortcutCaptureService);
  private readonly registry = inject(CommandRegistryService);
  private readonly shortcuts = inject(ShortcutService);

  readonly open = this.capture.open;
  readonly stagedBinding = signal<string>('');
  readonly conflictId = signal<string | null>(null);
  readonly titleId = `capture-title-${++uid}`;

  readonly isMac = /Mac|iPhone|iPad|iPod/i.test(
    typeof navigator !== 'undefined' ? navigator.platform || navigator.userAgent : ''
  );

  readonly command = computed(() => {
    const id = this.open();
    return id ? this.registry.byId(id) ?? null : null;
  });

  readonly currentBindingDisplay = computed(() => {
    const cmd = this.command();
    if (!cmd) return '';
    return formatBindingForDisplay(this.shortcuts.getBinding(cmd.id), this.isMac);
  });

  readonly hasCurrentBinding = computed(() => {
    const cmd = this.command();
    if (!cmd) return false;
    return !!this.shortcuts.getBinding(cmd.id);
  });

  readonly stagedDisplay = computed(() =>
    formatBindingForDisplay(this.stagedBinding(), this.isMac)
  );

  readonly conflictTitle = computed(() => {
    const id = this.conflictId();
    if (!id) return null;
    return this.registry.byId(id)?.title ?? id;
  });

  private readonly pressedKeys = new Set<string>();

  constructor() {
    // Reset every recording-attempt's state when the popup closes.
    effect(() => {
      if (this.open() === null) {
        this.stagedBinding.set('');
        this.conflictId.set(null);
        this.pressedKeys.clear();
      }
    });
  }

  onClose(): void {
    this.capture.hide();
  }

  onCaptureKeydown(event: KeyboardEvent): void {
    event.preventDefault();
    event.stopPropagation();
    if (event.key === 'Escape') {
      this.onClose();
      return;
    }
    this.pressedKeys.add(event.key);
    const binding = bindingFromEvent(event);
    if (!binding) return; // modifier-only; wait for the keyup → keydown cycle
    this.stagedBinding.set(binding);
    const cmd = this.command();
    if (!cmd) return;
    this.conflictId.set(this.shortcuts.wouldConflict(cmd.id, binding));
  }

  onCaptureKeyup(event: KeyboardEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.pressedKeys.delete(event.key);
    if (this.pressedKeys.size > 0) return;
    const binding = this.stagedBinding();
    if (!binding) return;
    if (this.conflictId()) return; // wait for explicit Override
    this.commit(binding, false);
  }

  commitStaged(override: boolean): void {
    const binding = this.stagedBinding();
    if (!binding) return;
    this.commit(binding, override);
  }

  private commit(binding: string, override: boolean): void {
    const cmd = this.command();
    if (!cmd) return;
    if (override && this.conflictId()) {
      this.shortcuts.clearBinding(this.conflictId()!);
    }
    const result = this.shortcuts.setBinding(cmd.id, binding);
    if (result.ok) {
      this.onClose();
    } else {
      this.conflictId.set(result.conflictId ?? null);
    }
  }
}
