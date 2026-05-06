import { Injectable, computed, signal, type Signal } from '@angular/core';
import type { Command, CommandScope } from './command';
import { CommandRegistryService } from './command-registry.service';
import {
  bindingFromEvent,
  expandBindingForMatch,
  hasCommandModifier,
  isCaptureField,
  isEditableTarget,
  normalizeBinding,
} from './binding-utils';

const STORAGE_KEY = 'shortcutBindings';

export interface SetBindingResult {
  ok: boolean;
  conflictId?: string;
}

/**
 * Owns the user's keyboard binding overrides for every registered
 * command. Persists to `localStorage`, exposes a reactive `bindings`
 * signal, and resolves bindings against the registry's defaults.
 *
 * Phase 1: data-only. The dispatcher (document-level keydown) is
 * intentionally NOT attached here yet — it lands in phase 2 once the
 * default-commands registration is in place.
 */
@Injectable({ providedIn: 'root' })
export class ShortcutService {
  private readonly customSignal = signal<Record<string, string>>(
    this.loadCustom()
  );

  /** Resolved bindings: customSignal merged on top of defaults. */
  readonly bindings: Signal<Record<string, string>> = computed(() => {
    const custom = this.customSignal();
    const out: Record<string, string> = {};
    for (const cmd of this.registry.all()) {
      if (Object.prototype.hasOwnProperty.call(custom, cmd.id)) {
        out[cmd.id] = custom[cmd.id];
      } else {
        out[cmd.id] = cmd.defaultBinding ?? '';
      }
    }
    return out;
  });

  constructor(private readonly registry: CommandRegistryService) {}

  /** Resolve the active binding for a command. Empty string = unbound. */
  getBinding(commandId: string): string {
    const custom = this.customSignal();
    if (Object.prototype.hasOwnProperty.call(custom, commandId)) {
      return custom[commandId];
    }
    return this.registry.byId(commandId)?.defaultBinding ?? '';
  }

  /** True when the user has overridden this command's default. */
  isCustom(commandId: string): boolean {
    return Object.prototype.hasOwnProperty.call(this.customSignal(), commandId);
  }

  /**
   * Set a binding. Rejects with `conflictId` when another command in an
   * overlapping scope already uses the binding. Disjoint scopes (e.g.
   * `sidebar` vs `editor`) may share a key.
   *
   * - Empty `binding` is recorded as an explicit unbind (`''`).
   * - A binding that equals the command's default removes the override.
   */
  setBinding(commandId: string, binding: string): SetBindingResult {
    const target = this.registry.byId(commandId);
    if (!target) {
      return { ok: false };
    }

    const normalized = normalizeBinding(binding);
    const conflict = this.findConflict(target.id, target.scopes, normalized);
    if (conflict) {
      return { ok: false, conflictId: conflict };
    }

    const next = { ...this.customSignal() };
    if (!normalized) {
      next[commandId] = '';
    } else if (normalized === target.defaultBinding) {
      delete next[commandId];
    } else {
      next[commandId] = normalized;
    }
    this.customSignal.set(next);
    this.persist(next);
    return { ok: true };
  }

  /** Mark this command as explicitly unbound (empty string). */
  clearBinding(commandId: string): void {
    if (!this.registry.byId(commandId)) {
      return;
    }
    const next = { ...this.customSignal(), [commandId]: '' };
    this.customSignal.set(next);
    this.persist(next);
  }

  /** Drop the override and return to the registered default. */
  resetBinding(commandId: string): void {
    if (!this.registry.byId(commandId)) {
      return;
    }
    const current = this.customSignal();
    if (!Object.prototype.hasOwnProperty.call(current, commandId)) {
      return;
    }
    const next = { ...current };
    delete next[commandId];
    this.customSignal.set(next);
    this.persist(next);
  }

  /**
   * Look up a registered command for a given binding within the active
   * scopes. Returns the command id, or null. Mod-prefixed stored
   * bindings expand to both Meta- and Ctrl- variants at match time.
   */
  resolveBinding(
    binding: string,
    activeScopes: readonly CommandScope[]
  ): string | null {
    const normalized = normalizeBinding(binding);
    if (!normalized) {
      return null;
    }
    const active = new Set(activeScopes);
    for (const cmd of this.registry.all()) {
      const inScope =
        cmd.scopes.length === 0 || cmd.scopes.some((s) => active.has(s));
      if (!inScope) continue;
      const stored = this.getBinding(cmd.id);
      if (!stored) continue;
      const matches = expandBindingForMatch(stored);
      if (matches.includes(normalized)) {
        return cmd.id;
      }
    }
    return null;
  }

  /**
   * Try to handle a keyboard event by running the first matching
   * command.
   *
   * Three early bails are load-bearing for "shortcuts don't break the
   * rest of the app":
   *
   * 1. Capture surfaces (`data-capture-field` — the shortcut-rebind
   *    faux-input) bail unconditionally so the user can record any
   *    keystroke (including `Mod+S`) as a binding without the
   *    dispatcher claiming it first.
   * 2. Editable targets (`<input>`, `<textarea>`, `<select>`,
   *    contenteditable) let the keystroke through untouched *unless*
   *    the event carries the platform command modifier (`Ctrl` or
   *    `Meta`). That keeps normal typing free while letting `Mod+E`,
   *    `Mod+P`, `Mod+K`, etc. remain reachable from inside the editor.
   *    Browser- and editor-native combos (`Mod+S`, `Mod+F`, `Mod+Z`,
   *    `Mod+A`, `Mod+C`, …) only collide if registered as a non-readonly
   *    command — register sparingly.
   * 3. Readonly catalog entries (CodeMirror keymap, focus-dependent
   *    sidebar keys) are skipped entirely. They exist so the palette and
   *    help overlay can advertise them; dispatching their no-op `run`
   *    plus `preventDefault` would silently swallow the browser's native
   *    Cmd+S / Cmd+F / Tab / Esc behaviour app-wide.
   *
   * Scope is not pre-filtered — every command's `when()` is the source
   * of truth, and a command's predicate decides whether it is currently
   * applicable. Returns true when a command fired (and the event has
   * been preventDefault/stopPropagation'd).
   */
  dispatch(event: KeyboardEvent): boolean {
    const eventBinding = bindingFromEvent(event);
    if (!eventBinding) {
      return false;
    }
    if (isCaptureField(event.target)) {
      return false;
    }
    const blockedByEditable =
      isEditableTarget(event.target) && !hasCommandModifier(eventBinding);
    for (const cmd of this.registry.all()) {
      if (cmd.readonly) {
        continue;
      }
      if (blockedByEditable) {
        continue;
      }
      if (!this.commandMatches(cmd, eventBinding)) {
        continue;
      }
      if (cmd.when && !cmd.when()) {
        continue;
      }
      event.preventDefault();
      event.stopPropagation();
      void cmd.run();
      return true;
    }
    return false;
  }

  /**
   * Attach a single document-level keydown listener on capture phase
   * so registered commands fire before component handlers (notably
   * before CodeMirror's keymap claims its keys). Idempotent — calling
   * twice is a no-op. Returns a detach function for tests.
   */
  attachGlobalListener(target: EventTarget = document): () => void {
    if (this.attached) {
      return this.detachFn ?? (() => undefined);
    }
    const listener = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        this.dispatch(e);
      }
    };
    target.addEventListener('keydown', listener, true);
    this.attached = true;
    this.detachFn = () => {
      target.removeEventListener('keydown', listener, true);
      this.attached = false;
      this.detachFn = null;
    };
    return this.detachFn;
  }

  private attached = false;
  private detachFn: (() => void) | null = null;

  private commandMatches(cmd: Command, eventBinding: string): boolean {
    const stored = this.getBinding(cmd.id);
    if (!stored) return false;
    const alts = expandBindingForMatch(stored);
    return alts.includes(eventBinding);
  }

  /**
   * Pure conflict probe — does NOT mutate. Returns the id of the
   * other command that would clash with this binding, or null. Used
   * by the rebind UI to display a conflict before the user commits.
   */
  wouldConflict(commandId: string, binding: string): string | null {
    const target = this.registry.byId(commandId);
    if (!target) return null;
    const normalized = normalizeBinding(binding);
    return this.findConflict(target.id, target.scopes, normalized);
  }

  private findConflict(
    commandId: string,
    scopes: readonly CommandScope[],
    binding: string
  ): string | null {
    if (!binding) {
      return null;
    }
    const target = new Set(scopes);
    for (const other of this.registry.all()) {
      if (other.id === commandId) continue;
      const overlaps =
        other.scopes.length === 0 ||
        scopes.length === 0 ||
        other.scopes.some((s) => target.has(s));
      if (!overlaps) continue;
      if (this.getBinding(other.id) === binding) {
        return other.id;
      }
    }
    return null;
  }

  private loadCustom(): Record<string, string> {
    try {
      if (typeof localStorage === 'undefined') return {};
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, string>;
      }
      return {};
    } catch {
      return {};
    }
  }

  private persist(value: Record<string, string>): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch {
      /* quota / private mode — keep in-memory state, drop persistence */
    }
  }
}
