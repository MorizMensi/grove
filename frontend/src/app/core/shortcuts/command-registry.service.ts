import { Injectable, signal, type Signal } from '@angular/core';
import type { Command, CommandScope } from './command';

/**
 * In-memory registry of every user-invokable action. Populated once at
 * app boot from `default-commands.ts`. The dispatcher and the command
 * palette read from here; the help overlay groups by category.
 *
 * Phase 1 keeps the surface intentionally small: register, list, look
 * up by id, filter by scope. No keydown wiring yet — that lands in
 * phase 2 alongside the `ShortcutService` dispatcher.
 */
@Injectable({ providedIn: 'root' })
export class CommandRegistryService {
  private readonly commandsSignal = signal<readonly Command[]>([]);
  readonly commands: Signal<readonly Command[]> = this.commandsSignal.asReadonly();

  /**
   * Append commands to the registry. Duplicate ids replace prior
   * entries (last writer wins) so tests can reset state by re-calling
   * with the same id; production code calls this exactly once.
   */
  register(commands: readonly Command[]): void {
    if (commands.length === 0) {
      return;
    }
    const next = new Map<string, Command>();
    for (const existing of this.commandsSignal()) {
      next.set(existing.id, existing);
    }
    for (const cmd of commands) {
      next.set(cmd.id, cmd);
    }
    this.commandsSignal.set(Array.from(next.values()));
  }

  /**
   * Remove commands by id. Components call this on destroy so the
   * registry doesn't leak entries pointing at torn-down closures.
   */
  unregister(ids: readonly string[]): void {
    if (ids.length === 0) return;
    const drop = new Set(ids);
    this.commandsSignal.set(
      this.commandsSignal().filter((c) => !drop.has(c.id))
    );
  }

  /** Wipe the registry. Test-only helper; never called in production. */
  clear(): void {
    this.commandsSignal.set([]);
  }

  /** Full list, for the command palette and help overlay. */
  all(): readonly Command[] {
    return this.commandsSignal();
  }

  byId(id: string): Command | undefined {
    return this.commandsSignal().find((c) => c.id === id);
  }

  /**
   * Commands whose scope is active in the current context AND whose
   * `when()` predicate (if any) returns true. Pass the set of
   * currently-active scopes; the dispatcher computes that from
   * route/mode/focus.
   */
  available(activeScopes: readonly CommandScope[]): readonly Command[] {
    const active = new Set(activeScopes);
    return this.commandsSignal().filter((cmd) => {
      const scopeOk =
        cmd.scopes.length === 0 || cmd.scopes.some((s) => active.has(s));
      if (!scopeOk) {
        return false;
      }
      return cmd.when ? cmd.when() : true;
    });
  }
}
