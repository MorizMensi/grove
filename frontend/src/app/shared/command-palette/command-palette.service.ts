import { Injectable, signal, type Signal } from '@angular/core';

/**
 * Owns the open/close state for the command palette overlay. Kept
 * separate from the component so any code path (registry command,
 * future menu item, deep-link) can toggle it without holding a
 * component reference.
 */
@Injectable({ providedIn: 'root' })
export class CommandPaletteService {
  private readonly openSignal = signal(false);
  readonly open: Signal<boolean> = this.openSignal.asReadonly();

  show(): void {
    this.openSignal.set(true);
  }

  hide(): void {
    this.openSignal.set(false);
  }

  toggle(): void {
    this.openSignal.update((v) => !v);
  }
}
