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

  /** Write the draft for a cwd. Replaces any prior value.
   *
   * Idempotent on structural equality so an autosave effect that runs
   * with unchanged content does not churn `_drafts` identity (which
   * would re-trigger any signal consumer of the map). Rate-limited as
   * a hard backstop: if more than 50 writes land in any 1s window we
   * throw, which breaks the calling effect's CD reaction loop instead
   * of letting it grow the heap unchecked.
   */
  set(cwd: string, draft: PromptSpec): void {
    const existing = this._drafts()[cwd];
    if (existing && draftsEqual(existing, draft)) return;
    this.recordWrite();
    this.mutate((map) => ({ ...map, [cwd]: draft }));
  }

  /* Rolling 1s window of write timestamps. Constant memory; entries
   * older than the window are discarded on every write. */
  private readonly writeWindow: number[] = [];
  private static readonly WRITE_WINDOW_MS = 1000;
  private static readonly WRITE_WINDOW_MAX = 50;

  private recordWrite(): void {
    const now =
      typeof performance !== 'undefined' ? performance.now() : Date.now();
    const cutoff = now - DraftsStore.WRITE_WINDOW_MS;
    while (this.writeWindow.length > 0 && this.writeWindow[0] < cutoff) {
      this.writeWindow.shift();
    }
    this.writeWindow.push(now);
    if (this.writeWindow.length > DraftsStore.WRITE_WINDOW_MAX) {
      this.writeWindow.length = 0;
      throw new Error(
        'DraftsStore: autosave thrash detected (>50 writes/1s). ' +
          'Aborting to avoid the chat-feedback-loop bug.',
      );
    }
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

function draftsEqual(a: PromptSpec, b: PromptSpec): boolean {
  if (a === b) return true;
  if (
    a.role !== b.role ||
    a.mode !== b.mode ||
    a.cwd !== b.cwd ||
    (a.blocks ?? []) !== (b.blocks ?? [])
  ) {
    return false;
  }
  const at = a.allowedTools ?? [];
  const bt = b.allowedTools ?? [];
  if (at === bt) return true;
  if (at.length !== bt.length) return false;
  for (let i = 0; i < at.length; i++) if (at[i] !== bt[i]) return false;
  return true;
}

function isPromptSpecShape(value: unknown): value is PromptSpec {
  if (!value || typeof value !== 'object') return false;
  const s = value as Partial<PromptSpec>;
  return typeof s.role === 'string' && Array.isArray(s.blocks);
}
