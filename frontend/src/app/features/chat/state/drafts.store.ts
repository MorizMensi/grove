import { Injectable, signal, type Signal } from '@angular/core';

import type { PromptSpec } from '@shared/types/chat';

import { readJson, writeJson } from './storage';

const KEY = 'grove.chat.drafts.v1';

type DraftMap = Record<string, PromptSpec>;

/**
 * Per-cwd autosaved prompt drafts. The user's in-flight canvas +
 * role + mode + tools is persisted under the active cwd so refreshing
 * the page or switching between cwds doesn't lose work.
 *
 * Keyed by cwd because that's the natural grouping in the UI: each
 * project a user runs the chat against effectively has its own
 * working draft. Switching cwd swaps drafts.
 */
@Injectable({ providedIn: 'root' })
export class DraftsStore {
  private readonly _drafts = signal<DraftMap>(this.read());

  readonly drafts: Signal<DraftMap> = this._drafts.asReadonly();

  /** Read the draft for a cwd. Returns undefined when empty. */
  get(cwd: string): PromptSpec | undefined {
    return this._drafts()[cwd];
  }

  /** Write the draft for a cwd. Replaces any prior value. */
  set(cwd: string, draft: PromptSpec): void {
    this.mutate((map) => ({ ...map, [cwd]: draft }));
  }

  /** Drop the draft for a cwd. */
  clear(cwd: string): void {
    this.mutate((map) => {
      if (!(cwd in map)) return map;
      const next = { ...map };
      delete next[cwd];
      return next;
    });
  }

  /** Drop every draft. Useful for tests; not exposed in the UI. */
  clearAll(): void {
    this._drafts.set({});
    writeJson(KEY, {});
  }

  /** Replace the entire draft map. Used by the import flow when the
   *  user picks "replace" mode; the merge / dry-run paths build the
   *  combined map upstream and call this with the final state. */
  replaceAll(drafts: Record<string, PromptSpec>): void {
    const filtered: DraftMap = {};
    for (const [k, v] of Object.entries(drafts)) {
      if (isPromptSpecShape(v)) filtered[k] = v;
    }
    this._drafts.set(filtered);
    writeJson(KEY, filtered);
  }

  private mutate(fn: (map: DraftMap) => DraftMap): void {
    const next = fn(this._drafts());
    this._drafts.set(next);
    writeJson(KEY, next);
  }

  private read(): DraftMap {
    const raw = readJson<unknown>(KEY, {});
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: DraftMap = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (isPromptSpecShape(v)) out[k] = v;
    }
    return out;
  }
}

function isPromptSpecShape(value: unknown): value is PromptSpec {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<PromptSpec>;
  return typeof s.role === 'string' && Array.isArray(s.blocks);
}
