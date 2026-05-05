import { computed, Injectable, signal, type Signal } from '@angular/core';

import type { PermissionMode, PlacedBlock, Role } from '@shared/types/chat';

import { BUILTIN_ROLES } from './roles.builtin';
import { readJson, writeJson } from './storage';

const KEY = 'grove.chat.roles.v1';

let counter = 0;
function uniqueId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

export interface SaveCurrentInput {
  label: string;
  prefix?: string;
  mode: PermissionMode;
  allowedTools: readonly string[];
  description?: string;
  /** snapshot of the current canvas — pinned into the role's prefix
   *  block when the user wants the canvas itself to ride along */
  canvasSnapshot?: readonly PlacedBlock[];
}

/**
 * Roles store. Holds the user-owned roles in localStorage; the public
 * `roles` signal merges built-ins (read-only) with user records so
 * the rest of the chat surface treats them as one list.
 *
 * Built-ins cannot be edited or removed — `update`/`remove` calls
 * targeting a built-in id are silent no-ops. Use `duplicate` to
 * fork a built-in into a writable user role.
 */
@Injectable({ providedIn: 'root' })
export class RolesStore {
  private readonly _userRoles = signal<readonly Role[]>(this.read());

  readonly userRoles: Signal<readonly Role[]> = this._userRoles.asReadonly();

  readonly roles: Signal<readonly Role[]> = computed(() => [
    ...BUILTIN_ROLES,
    ...this._userRoles(),
  ]);

  /** Add a user role. Returns the persisted record (with assigned id). */
  add(role: Omit<Role, 'id' | 'builtin'> & { id?: string }): Role {
    const id = role.id ?? uniqueId('role');
    const record: Role = { ...role, id, builtin: false };
    this.mutate((list) => [...list, record]);
    return record;
  }

  /** Update a user role. No-op for built-ins. */
  update(id: string, patch: Partial<Omit<Role, 'id' | 'builtin'>>): void {
    this.mutate((list) =>
      list.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    );
  }

  /** Remove a user role. No-op for built-ins. */
  remove(id: string): void {
    this.mutate((list) => list.filter((r) => r.id !== id));
  }

  /**
   * Duplicate any role (built-in or user) into a new user-owned
   * record. The clone takes a fresh id, drops the builtin flag, and
   * appends "(copy)" to the label.
   */
  duplicate(id: string): Role | null {
    const source = this.roles().find((r) => r.id === id);
    if (!source) return null;
    return this.add({
      label: `${source.label} (copy)`,
      prefix: source.prefix,
      mode: source.mode,
      allowedTools: [...source.allowedTools],
      disallowedTools: source.disallowedTools
        ? [...source.disallowedTools]
        : undefined,
      systemPromptAddendum: source.systemPromptAddendum,
      description: source.description,
    });
  }

  /**
   * Promote the current canvas + mode + tools into a new user role.
   * Used by the role-selector's "Save current as role…" affordance.
   * The canvas snapshot is currently dropped (the spec says the role
   * stores the *shape* of a run, not its contents); kept in the
   * input for forward-compat.
   */
  saveCurrentAsRole(input: SaveCurrentInput): Role {
    return this.add({
      label: input.label,
      prefix: input.prefix ?? '',
      mode: input.mode,
      allowedTools: [...input.allowedTools],
      description: input.description,
    });
  }

  /** Test hook: replace the entire user-roles list (e.g. for restore). */
  replaceUserRoles(roles: readonly Role[]): void {
    this._userRoles.set(roles.map((r) => ({ ...r, builtin: false })));
    writeJson(KEY, this._userRoles());
  }

  private mutate(fn: (list: readonly Role[]) => readonly Role[]): void {
    const next = fn(this._userRoles());
    this._userRoles.set(next);
    writeJson(KEY, next);
  }

  private read(): readonly Role[] {
    const raw = readJson<unknown>(KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((r): r is Role => isRoleShape(r))
      .map((r) => ({ ...r, builtin: false }));
  }
}

function isRoleShape(value: unknown): value is Role {
  if (!value || typeof value !== 'object') return false;
  const r = value as Partial<Role>;
  return (
    typeof r.id === 'string' &&
    typeof r.label === 'string' &&
    typeof r.prefix === 'string' &&
    typeof r.mode === 'string' &&
    Array.isArray(r.allowedTools)
  );
}
