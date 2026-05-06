/**
 * Durable per-session log for the chat surface.
 *
 * Two files per session live under `~/.cache/grove-chat/`:
 *
 *   <sessionId>.jsonl     — every emitted SessionFrame, one per line.
 *                           Default-event frames are stored as the
 *                           raw `data` JSON; synthetic named-event
 *                           frames are tagged with the `_grove`
 *                           sentinel per design line 393:
 *                             {"_grove":"status","state":"done",…}
 *                           Data fields inline-spread alongside the
 *                           sentinel. Reader also accepts the legacy
 *                           `@event` form for caches written by older
 *                           builds.
 *
 *   <sessionId>.meta.json — atomic-write JSON sidecar carrying
 *                           `{ startedAt, endedAt?, role, mode, cwd,
 *                           status, exitCode?, … }`. The session list
 *                           renders straight from these without ever
 *                           reading the JSONL.
 *
 * The cache directory is the source of truth — losing the in-memory
 * map (server restart, crash) doesn't lose a finished session. Boot
 * merges every `.meta.json` into the in-memory map; `readLog` replays
 * `.jsonl` line by line to satisfy `GET /api/chat/sessions/:id/log`.
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  appendFile,
  mkdir,
  readFile,
  readdir,
} from 'node:fs/promises';

import { atomicWrite } from '../fs-atomic.js';
import type { ChatSession } from './session-types.js';

export interface LogFrame {
  /** SSE event name; absent → default 'message' frame. */
  event?: string;
  data: unknown;
}

export interface JsonlLog {
  /** Cache root the log is rooted at. */
  readonly dir: string;
  /** Append a single frame to `<sid>.jsonl`. Creates dir on first use. */
  append(sid: string, frame: LogFrame): Promise<void>;
  /** Atomic-write the meta sidecar. */
  writeMeta(meta: ChatSession): Promise<void>;
  /** Read a single sidecar back; null if missing or malformed. */
  loadMeta(sid: string): Promise<ChatSession | null>;
  /** Boot merge: read every sidecar in the cache dir. */
  loadAllMeta(): Promise<readonly ChatSession[]>;
  /** Replay the JSONL log into frames; [] if missing. */
  readLog(sid: string): Promise<readonly LogFrame[]>;
}

export interface JsonlLogOptions {
  /** Override the cache directory. Defaults to `~/.cache/grove-chat`. */
  dir?: string;
}

/* Tracks per-instance "have we mkdir'd" so the first write is the
 * only one that pays for it. */
function defaultDir(): string {
  return join(homedir(), '.cache', 'grove-chat');
}

export function createJsonlLog(options: JsonlLogOptions = {}): JsonlLog {
  const dir = options.dir ?? defaultDir();
  let ensured = false;

  async function ensureDir(): Promise<void> {
    if (ensured) return;
    await mkdir(dir, { recursive: true });
    ensured = true;
  }

  function logPath(sid: string): string {
    return join(dir, `${encodeId(sid)}.jsonl`);
  }

  function metaPath(sid: string): string {
    return join(dir, `${encodeId(sid)}.meta.json`);
  }

  async function append(sid: string, frame: LogFrame): Promise<void> {
    await ensureDir();
    let wire: unknown;
    if (frame.event) {
      /* Tag synthetic frames with the `_grove` sentinel per design
       * line 393. Inline-spread data fields so a status frame reads
       * `{_grove:"status", state:"done", exitCode:0}` rather than
       * nesting a `data` envelope — matches the spec's literal
       * `{"_grove":"status",…}` notation. Non-object data falls back
       * to the nested form so unusual payloads still round-trip. */
      if (isPlainObject(frame.data)) {
        wire = { _grove: frame.event, ...frame.data };
      } else {
        wire = { _grove: frame.event, data: frame.data };
      }
    } else {
      wire = frame.data;
    }
    await appendFile(logPath(sid), JSON.stringify(wire) + '\n', 'utf8');
  }

  async function writeMeta(meta: ChatSession): Promise<void> {
    await ensureDir();
    await atomicWrite(metaPath(meta.id), JSON.stringify(meta, null, 2));
  }

  async function loadMeta(sid: string): Promise<ChatSession | null> {
    try {
      const text = await readFile(metaPath(sid), 'utf8');
      const parsed = JSON.parse(text) as ChatSession;
      if (!isValidMeta(parsed)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async function loadAllMeta(): Promise<readonly ChatSession[]> {
    let names: string[];
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const metas: ChatSession[] = [];
    for (const name of names) {
      if (!name.endsWith('.meta.json')) continue;
      const text = await readFile(join(dir, name), 'utf8').catch(() => null);
      if (text === null) continue;
      try {
        const parsed = JSON.parse(text) as ChatSession;
        if (isValidMeta(parsed)) metas.push(parsed);
      } catch {
        /* malformed meta — skip silently */
      }
    }
    /* Newest first. */
    metas.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return metas;
  }

  async function readLog(sid: string): Promise<readonly LogFrame[]> {
    let text: string;
    try {
      text = await readFile(logPath(sid), 'utf8');
    } catch {
      return [];
    }
    const frames: LogFrame[] = [];
    for (const raw of text.split('\n')) {
      const line = raw.trim();
      if (line.length === 0) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const obj = parsed as Record<string, unknown>;
        /* Current format: `_grove` sentinel with inline data. */
        if (typeof obj['_grove'] === 'string') {
          const event = obj['_grove'];
          const rest: Record<string, unknown> = {};
          for (const k of Object.keys(obj)) {
            if (k !== '_grove') rest[k] = obj[k];
          }
          /* If only a `data` key remains we wrote the nested fallback
           * form (non-object data); unwrap it. Otherwise the inline
           * spread is the authoritative shape. */
          const keys = Object.keys(rest);
          const data = keys.length === 1 && keys[0] === 'data' ? rest['data'] : rest;
          frames.push({ event, data });
          continue;
        }
        /* Legacy: `@event` sentinel from caches written by older builds. */
        if (typeof obj['@event'] === 'string') {
          frames.push({ event: obj['@event'], data: obj['data'] });
          continue;
        }
      }
      frames.push({ data: parsed });
    }
    return frames;
  }

  return {
    dir,
    append,
    writeMeta,
    loadMeta,
    loadAllMeta,
    readLog,
  };
}

/* ── Helpers ───────────────────────────────────────────────────── */

/* Session ids are server-generated (`s-<n>`) so this is defence in
 * depth — never let a stray slash escape the cache dir. */
function encodeId(sid: string): string {
  return sid.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

function isValidMeta(obj: unknown): obj is ChatSession {
  if (!obj || typeof obj !== 'object') return false;
  const m = obj as Record<string, unknown>;
  return (
    typeof m['id'] === 'string' &&
    typeof m['cwd'] === 'string' &&
    typeof m['role'] === 'string' &&
    typeof m['mode'] === 'string' &&
    typeof m['status'] === 'string' &&
    typeof m['startedAt'] === 'string'
  );
}
