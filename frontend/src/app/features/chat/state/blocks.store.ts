import { computed, Injectable, signal, type Signal } from '@angular/core';

import type { BlockCategory, BlockSource } from '@shared/types/chat';

import { BUILTIN_BLOCKS } from './blocks.builtin';
import { readJson, writeJson } from './storage';

const KEY = 'grove.chat.blocks.v1';

let counter = 0;
function uniqueId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

/**
 * Blocks store. Mirrors RolesStore: holds user-owned BlockSource
 * records in localStorage and exposes a `blocks` signal that merges
 * built-ins (read-only) with user blocks.
 *
 * `update`/`remove` are silent no-ops for built-ins; use `duplicate`
 * to fork a built-in into an editable user block.
 */
@Injectable({ providedIn: 'root' })
export class BlocksStore {
  private readonly _userBlocks = signal<readonly BlockSource[]>(this.read());

  readonly userBlocks: Signal<readonly BlockSource[]> =
    this._userBlocks.asReadonly();

  readonly blocks: Signal<readonly BlockSource[]> = computed(() => [
    ...BUILTIN_BLOCKS,
    ...this._userBlocks(),
  ]);

  add(block: Omit<BlockSource, 'id' | 'builtin'> & { id?: string }): BlockSource {
    const id = block.id ?? `${block.category}:${uniqueId('block')}`;
    const record: BlockSource = { ...block, id, builtin: false };
    this.mutate((list) => [...list, record]);
    return record;
  }

  update(
    id: string,
    patch: Partial<Omit<BlockSource, 'id' | 'builtin'>>,
  ): void {
    this.mutate((list) =>
      list.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    );
  }

  remove(id: string): void {
    this.mutate((list) => list.filter((b) => b.id !== id));
  }

  duplicate(id: string): BlockSource | null {
    const source = this.blocks().find((b) => b.id === id);
    if (!source) return null;
    return this.add({
      category: source.category,
      label: `${source.label}-copy`,
      body: source.body,
    });
  }

  /** Promote a placed-block edit back to a *new* user-owned source. */
  promoteToSource(input: {
    category: BlockCategory;
    label: string;
    body: string;
  }): BlockSource {
    return this.add(input);
  }

  /** Test hook: replace the entire user-blocks list. */
  replaceUserBlocks(blocks: readonly BlockSource[]): void {
    this._userBlocks.set(blocks.map((b) => ({ ...b, builtin: false })));
    writeJson(KEY, this._userBlocks());
  }

  private mutate(
    fn: (list: readonly BlockSource[]) => readonly BlockSource[],
  ): void {
    const next = fn(this._userBlocks());
    this._userBlocks.set(next);
    writeJson(KEY, next);
  }

  private read(): readonly BlockSource[] {
    const raw = readJson<unknown>(KEY, []);
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((b): b is BlockSource => isBlockShape(b))
      .map((b) => ({ ...b, builtin: false }));
  }
}

function isBlockShape(value: unknown): value is BlockSource {
  if (!value || typeof value !== 'object') return false;
  const b = value as Partial<BlockSource>;
  return (
    typeof b.id === 'string' &&
    typeof b.category === 'string' &&
    typeof b.label === 'string' &&
    typeof b.body === 'string'
  );
}
