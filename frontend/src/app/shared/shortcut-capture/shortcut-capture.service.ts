import { Injectable, signal, type Signal } from '@angular/core';

/**
 * Owns the open/close state for the popup that records a new keyboard
 * binding. Mirrors `CommandPaletteService`: kept separate from the
 * component so any code path (help-overlay row, palette deep-link,
 * future menu item) can request a rebind without holding a component
 * reference.
 *
 * The signal carries the target command id (null when closed) so the
 * single root-mounted modal can render the right command's context.
 */
@Injectable({ providedIn: 'root' })
export class ShortcutCaptureService {
  private readonly target = signal<string | null>(null);
  readonly open: Signal<string | null> = this.target.asReadonly();

  show(commandId: string): void {
    this.target.set(commandId);
  }

  hide(): void {
    this.target.set(null);
  }
}
