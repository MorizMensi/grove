/**
 * Tests for the JSONL cache. Each test runs in a fresh temp dir so
 * boot-merge specs don't see leftover files from siblings.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createJsonlLog, type LogFrame } from './jsonl-log.js';
import type { ChatSession } from './session-types.js';

async function freshDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'grove-jsonl-'));
}

const SAMPLE_META: ChatSession = {
  id: 's-1',
  cwd: '/work/grove',
  role: 'plan',
  mode: 'plan',
  status: 'done',
  startedAt: '2026-05-05T12:00:00.000Z',
  endedAt: '2026-05-05T12:01:00.000Z',
  durationMs: 60000,
  exitCode: 0,
};

/* ── Append ───────────────────────────────────────────────────── */

test('append writes default-event frames as raw data', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.append('s-1', { data: { type: 'assistant' } });
    await log.append('s-1', { data: { type: 'user' } });
    const text = await readFile(join(dir, 's-1.jsonl'), 'utf8');
    const lines = text.trim().split('\n');
    assert.equal(lines.length, 2);
    assert.deepEqual(JSON.parse(lines[0]), { type: 'assistant' });
    assert.deepEqual(JSON.parse(lines[1]), { type: 'user' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('append tags named-event frames with the _grove sentinel (inline spread)', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.append('s-1', {
      event: 'status',
      data: { state: 'done', exitCode: 0 },
    });
    const text = await readFile(join(dir, 's-1.jsonl'), 'utf8');
    const parsed = JSON.parse(text.trim()) as Record<string, unknown>;
    /* Spec line 393: synthetic frames are `{"_grove":"status",…}`
     * with data fields inline-spread, not nested under a `data` key. */
    assert.equal(parsed['_grove'], 'status');
    assert.equal(parsed['state'], 'done');
    assert.equal(parsed['exitCode'], 0);
    assert.equal(parsed['data'], undefined, 'data must not be nested');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('append falls back to nested data when frame.data is not an object', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.append('s-1', { event: 'status', data: 42 });
    const text = await readFile(join(dir, 's-1.jsonl'), 'utf8');
    const parsed = JSON.parse(text.trim()) as Record<string, unknown>;
    assert.equal(parsed['_grove'], 'status');
    assert.equal(parsed['data'], 42);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('append creates the cache dir on first use', async () => {
  const root = await freshDir();
  const dir = join(root, 'subdir-that-does-not-exist');
  try {
    const log = createJsonlLog({ dir });
    await log.append('s-1', { data: { ok: true } });
    const text = await readFile(join(dir, 's-1.jsonl'), 'utf8');
    assert.match(text, /\{"ok":true\}/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('append sanitizes session ids that would escape the dir', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.append('../escape', { data: { ok: true } });
    /* The sanitized id replaces non-allow-listed chars with '_'. */
    const text = await readFile(join(dir, '___escape.jsonl'), 'utf8');
    assert.match(text, /\{"ok":true\}/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/* ── writeMeta / loadMeta round-trip ──────────────────────────── */

test('writeMeta + loadMeta round-trips a ChatSession', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.writeMeta(SAMPLE_META);
    const back = await log.loadMeta('s-1');
    assert.deepEqual(back, SAMPLE_META);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadMeta returns null when the file is missing', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    const back = await log.loadMeta('does-not-exist');
    assert.equal(back, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadMeta returns null when the file is malformed JSON', async () => {
  const dir = await freshDir();
  try {
    await writeFile(join(dir, 's-1.meta.json'), 'not-json', 'utf8');
    const log = createJsonlLog({ dir });
    const back = await log.loadMeta('s-1');
    assert.equal(back, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadMeta returns null when required fields are missing', async () => {
  const dir = await freshDir();
  try {
    await writeFile(
      join(dir, 's-1.meta.json'),
      JSON.stringify({ id: 's-1' }),
      'utf8',
    );
    const log = createJsonlLog({ dir });
    const back = await log.loadMeta('s-1');
    assert.equal(back, null);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/* ── loadAllMeta (boot merge) ─────────────────────────────────── */

test('loadAllMeta returns every sidecar in the dir', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.writeMeta(SAMPLE_META);
    await log.writeMeta({ ...SAMPLE_META, id: 's-2', startedAt: '2026-05-05T13:00:00.000Z' });
    const all = await log.loadAllMeta();
    assert.equal(all.length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadAllMeta sorts newest-first by startedAt', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.writeMeta({ ...SAMPLE_META, id: 's-1', startedAt: '2026-05-05T12:00:00.000Z' });
    await log.writeMeta({ ...SAMPLE_META, id: 's-2', startedAt: '2026-05-05T14:00:00.000Z' });
    await log.writeMeta({ ...SAMPLE_META, id: 's-3', startedAt: '2026-05-05T13:00:00.000Z' });
    const all = await log.loadAllMeta();
    assert.deepEqual(
      all.map((m) => m.id),
      ['s-2', 's-3', 's-1'],
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadAllMeta skips malformed sidecars but returns valid ones', async () => {
  const dir = await freshDir();
  try {
    await writeFile(join(dir, 'bad.meta.json'), 'not-json', 'utf8');
    const log = createJsonlLog({ dir });
    await log.writeMeta(SAMPLE_META);
    const all = await log.loadAllMeta();
    assert.equal(all.length, 1);
    assert.equal(all[0].id, 's-1');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('loadAllMeta returns [] when the cache dir is missing', async () => {
  const root = await freshDir();
  const dir = join(root, 'never-created');
  try {
    const log = createJsonlLog({ dir });
    const all = await log.loadAllMeta();
    assert.deepEqual(all, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('loadAllMeta ignores non-meta files', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.writeMeta(SAMPLE_META);
    await log.append('s-1', { data: { x: 1 } });
    await writeFile(join(dir, 'README.txt'), 'hi', 'utf8');
    const all = await log.loadAllMeta();
    assert.equal(all.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/* ── readLog round-trip ───────────────────────────────────────── */

test('readLog parses default-event frames back', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.append('s-1', { data: { type: 'assistant' } });
    await log.append('s-1', { data: { type: 'user' } });
    const frames = await log.readLog('s-1');
    assert.equal(frames.length, 2);
    assert.equal(frames[0].event, undefined);
    assert.deepEqual(frames[0].data, { type: 'assistant' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readLog parses named-event frames back', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.append('s-1', { event: 'status', data: { state: 'done' } });
    const frames = await log.readLog('s-1');
    assert.equal(frames.length, 1);
    assert.equal(frames[0].event, 'status');
    assert.deepEqual(frames[0].data, { state: 'done' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readLog accepts legacy @event sentinel for back-compat with old caches', async () => {
  const dir = await freshDir();
  try {
    /* Hand-write a legacy @event line as if a previous build had
     * written it; the reader must keep round-tripping it so existing
     * `~/.cache/grove-chat` files don't lose lifecycle frames. */
    await writeFile(
      join(dir, 's-1.jsonl'),
      JSON.stringify({ '@event': 'status', data: { state: 'aborted' } }) + '\n',
      'utf8',
    );
    const log = createJsonlLog({ dir });
    const frames = await log.readLog('s-1');
    assert.equal(frames.length, 1);
    assert.equal(frames[0].event, 'status');
    assert.deepEqual(frames[0].data, { state: 'aborted' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readLog returns [] when the log is missing', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    const frames = await log.readLog('does-not-exist');
    assert.deepEqual(frames, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readLog drops malformed lines and keeps the rest', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.append('s-1', { data: { type: 'assistant' } });
    /* Inject a malformed line. */
    const path = join(dir, 's-1.jsonl');
    const existing = await readFile(path, 'utf8');
    await writeFile(path, existing + 'not-json\n{"type":"user"}\n', 'utf8');
    const frames: readonly LogFrame[] = await log.readLog('s-1');
    assert.equal(frames.length, 2);
    assert.deepEqual(frames[0].data, { type: 'assistant' });
    assert.deepEqual(frames[1].data, { type: 'user' });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

/* ── Boot-merge integration: rewrite a meta after restart ─────── */

test('writeMeta updates an existing sidecar (status flip on close)', async () => {
  const dir = await freshDir();
  try {
    const log = createJsonlLog({ dir });
    await log.writeMeta({ ...SAMPLE_META, status: 'running' });
    /* Same sid, status flipped: simulates a session ending. */
    await log.writeMeta({ ...SAMPLE_META, status: 'done', exitCode: 0 });
    const back = await log.loadMeta('s-1');
    assert.equal(back?.status, 'done');
    assert.equal(back?.exitCode, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
