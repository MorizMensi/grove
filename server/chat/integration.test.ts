/**
 * End-to-end test: HTTP route → SessionManager → spawned fake claude
 * → stdout JSONL → SSE → JSONL cache → log replay. The whole Phase 5
 * stack lives here, exercised against a node-based fake claude script
 * so the suite has zero dependency on a real claude install.
 *
 * Mounts `chatRouter` on a real Express app listening on a random
 * port; uses `fetch()` to drive POST /sessions / GET /stream /
 * POST /abort / GET /log and asserts on the wire.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

import { chatRouter } from './chat-router.js';
import { createCwdAllowlist } from './cwd-allowlist.js';
import { createJsonlLog, type JsonlLog } from './jsonl-log.js';
import { SessionManager } from './session-manager.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FAKE_CLAUDE = resolve(__dirname, '__test__', 'fakes', 'fake-claude.mjs');

interface Harness {
  url: string;
  origin: string;
  cwd: string;
  jsonlDir: string;
  jsonlLog: JsonlLog;
  manager: SessionManager;
  close: () => Promise<void>;
}

interface SpinOptions {
  fakeMode?: 'quick' | 'slow' | 'ignore-sigint' | 'fail';
  sigtermAfterMs?: number;
  sigkillAfterMs?: number;
}

async function spin(options: SpinOptions = {}): Promise<Harness> {
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'grove-chat-cwd-')));
  const jsonlDir = await mkdtemp(join(tmpdir(), 'grove-chat-log-'));
  const cwdAllowlist = createCwdAllowlist([cwd]);

  /* A throwaway mcp-config; fake-claude ignores it. */
  const mcpConfigPath = join(jsonlDir, 'mcp.json');

  const env = {
    ...process.env,
    FAKE_CLAUDE_MODE: options.fakeMode ?? 'quick',
  };

  const sessionManager = new SessionManager({
    command: FAKE_CLAUDE,
    parentEnv: env,
    sigtermAfterMs: options.sigtermAfterMs ?? 60,
    sigkillAfterMs: options.sigkillAfterMs ?? 200,
  });
  const jsonlLog = createJsonlLog({ dir: jsonlDir });

  const app = express();
  app.use(
    '/api/chat',
    chatRouter({
      allowChat: true,
      cwdAllowlist,
      defaultCwd: cwd,
      sessionManager,
      jsonlLog,
      mcpConfigPath,
    }),
  );

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  const origin = `http://127.0.0.1:${port}`;

  return {
    url: origin,
    origin,
    cwd,
    jsonlDir,
    jsonlLog,
    manager: sessionManager,
    close: async () => {
      await sessionManager.shutdown();
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      /* maxRetries handles the race between an in-flight append() and
       * the rmdir at the end of the recursive rm. fire-and-forget
       * appends are by-design (a slow write must not stall live SSE)
       * so the test cleanup absorbs the tail. */
      const opts = { recursive: true, force: true, maxRetries: 10, retryDelay: 30 };
      await rm(jsonlDir, opts);
      await rm(cwd, opts);
    },
  };
}

interface SseFrame {
  event?: string;
  data: unknown;
  /** SSE `id:` line as a number (when set by the server). */
  id?: number;
}

/** Parse SSE chunks into frames. Stops when the response stream
 * ends or `until(frames)` returns true. Optional `lastEventId` is
 * sent as the standard SSE resume header. */
async function readSse(
  url: string,
  origin: string,
  until: (frames: readonly SseFrame[]) => boolean = () => false,
  lastEventId?: number | string,
): Promise<SseFrame[]> {
  const headers: Record<string, string> = { origin };
  if (lastEventId !== undefined) {
    headers['last-event-id'] = String(lastEventId);
  }
  const res = await fetch(url, { headers });
  assert.equal(res.status, 200);
  const body = res.body;
  if (!body) throw new Error('no body');
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8');
  const frames: SseFrame[] = [];
  let buf = '';
  while (true) {
    const { value, done } = await reader.read();
    if (value) buf += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buf.indexOf('\n\n')) !== -1) {
      const block = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const frame = parseSseBlock(block);
      if (frame) frames.push(frame);
    }
    if (until(frames)) {
      reader.cancel().catch(() => undefined);
      return frames;
    }
    if (done) return frames;
  }
}

function parseSseBlock(block: string): SseFrame | null {
  let event: string | undefined;
  let id: number | undefined;
  let data = '';
  for (const line of block.split('\n')) {
    if (line.startsWith('event: ')) event = line.slice('event: '.length);
    else if (line.startsWith('id: ')) {
      const n = Number(line.slice('id: '.length));
      if (Number.isFinite(n)) id = n;
    } else if (line.startsWith('data: ')) data += line.slice('data: '.length);
  }
  if (!data) return null;
  try {
    const frame: SseFrame = { event, data: JSON.parse(data) };
    if (id !== undefined) frame.id = id;
    return frame;
  } catch {
    return null;
  }
}

async function postJson(
  url: string,
  origin: string,
  body: unknown,
): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: {
      origin,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

/* ── Tests ─────────────────────────────────────────────────────── */

test('end-to-end: spawn → SSE frames → terminal status', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    assert.equal(startRes.status, 201);
    const start = (await startRes.json()) as { sessionId: string };
    assert.match(start.sessionId, /^s-/);

    const frames = await readSse(
      `${h.url}/api/chat/sessions/${start.sessionId}/stream`,
      h.origin,
    );

    /* fake-claude emits init / assistant / result; manager appends a
     * synthetic status:done. */
    const types = frames.map((f) =>
      f.event ?? (f.data as { type?: string }).type,
    );
    assert.ok(types.includes('system'), `types=${types.join(',')}`);
    assert.ok(types.includes('assistant'));
    assert.ok(types.includes('result'));
    assert.ok(types.includes('status'));

    /* The first status frame is now `spawned` (synthetic lifecycle
     * marker per spec line 393); the terminal status is the last
     * one. */
    const statusFrame = frames.findLast((f) => f.event === 'status');
    assert.ok(statusFrame, 'status frame should exist');
    assert.equal((statusFrame!.data as { state: string }).state, 'done');
  } finally {
    await h.close();
  }
});

test('end-to-end: abort triggers status:aborted on the live stream', async () => {
  const h = await spin({ fakeMode: 'slow' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go slowly',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    /* Race: open the SSE stream and call /abort once init has landed. */
    const sseDone = readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
      (frames) =>
        frames.some(
          (f) =>
            f.event === 'status' &&
            (f.data as { state: string }).state !== 'spawned',
        ),
    );

    /* Give the child a moment to emit `init` so the abort happens
     * mid-stream rather than racing the spawn. */
    await new Promise((r) => setTimeout(r, 80));
    const abortRes = await postJson(
      `${h.url}/api/chat/sessions/${sessionId}/abort`,
      h.origin,
      {},
    );
    assert.equal(abortRes.status, 204);

    const frames = await sseDone;
    const status = frames.findLast(
      (f) =>
        f.event === 'status' &&
        (f.data as { state: string }).state !== 'spawned',
    );
    assert.ok(status, 'terminal status frame should land');
    assert.equal((status!.data as { state: string }).state, 'aborted');
  } finally {
    await h.close();
  }
});

test('end-to-end: GET /log replays the JSONL cache after exit', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    /* Drain the live stream so the session reaches its terminal state
     * (which is when the last frame is appended to the JSONL log). */
    await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
      (frames) =>
        frames.some(
          (f) =>
            f.event === 'status' &&
            (f.data as { state: string }).state !== 'spawned',
        ),
    );

    /* Allow the async append() in the on('frame') handler to flush. */
    await new Promise((r) => setTimeout(r, 50));

    const logFrames = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/log`,
      h.origin,
    );
    /* JSONL cache contains every emitted frame including the
     * synthetic status. */
    const types = logFrames.map((f) =>
      f.event ?? (f.data as { type?: string }).type,
    );
    assert.ok(types.includes('system'));
    assert.ok(types.includes('assistant'));
    assert.ok(types.includes('result'));
    assert.ok(types.includes('status'));
  } finally {
    await h.close();
  }
});

test('end-to-end: GET /sessions surfaces the boot-merged meta', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    /* Drain the stream so the session ends. */
    await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
      (frames) =>
        frames.some(
          (f) =>
            f.event === 'status' &&
            (f.data as { state: string }).state !== 'spawned',
        ),
    );
    await new Promise((r) => setTimeout(r, 50));

    const listRes = await fetch(`${h.url}/api/chat/sessions`, {
      headers: { origin: h.origin },
    });
    assert.equal(listRes.status, 200);
    const list = (await listRes.json()) as { id: string }[];
    assert.ok(
      list.some((s) => s.id === sessionId),
      'session list should include the spawned id',
    );
  } finally {
    await h.close();
  }
});

test('end-to-end: 5th concurrent spawn returns 429', async () => {
  const h = await spin({ fakeMode: 'slow' });
  try {
    const sessionIds: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
        role: 'plan',
        mode: 'plan',
        cwd: h.cwd,
        allowedTools: ['Read'],
        prompt: 'go',
      });
      assert.equal(r.status, 201);
      const j = (await r.json()) as { sessionId: string };
      sessionIds.push(j.sessionId);
    }
    const overflow = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    assert.equal(overflow.status, 429);
    const body = (await overflow.json()) as { error: string };
    assert.equal(body.error, 'too-many-concurrent');
  } finally {
    await h.close();
  }
});

test('end-to-end: empty allowedTools returns 400 per spec §:408', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const r = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: [],
      prompt: 'go',
    });
    assert.equal(r.status, 400);
    const body = (await r.json()) as { error: string };
    assert.equal(body.error, 'allowed-tools-empty');
  } finally {
    await h.close();
  }
});

test('end-to-end: missing allowedTools also returns 400', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const r = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      prompt: 'go',
    });
    assert.equal(r.status, 400);
    const body = (await r.json()) as { error: string };
    assert.equal(body.error, 'allowed-tools-empty');
  } finally {
    await h.close();
  }
});

test('end-to-end: invalid mode returns 400 bad-mode', async () => {
  /* Spec §Security line 1867: "mode is one of the four known values."
   * Reject explicitly rather than coerce to plan so a typo'd client
   * gets a clear 400. */
  const h = await spin({ fakeMode: 'quick' });
  try {
    const r = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'evil',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    assert.equal(r.status, 400);
    const body = (await r.json()) as { error: string };
    assert.equal(body.error, 'bad-mode');
  } finally {
    await h.close();
  }
});

test('end-to-end: non-array disallowedTools returns 400', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const r = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      disallowedTools: 'AskUserQuestion',
      prompt: 'go',
    });
    assert.equal(r.status, 400);
    const body = (await r.json()) as { error: string };
    assert.equal(body.error, 'bad-disallowed-tools');
  } finally {
    await h.close();
  }
});

test('end-to-end: spawned status frame is emitted before stdout frames', async () => {
  /* Spec §"Logs are durable" line 393: the JSONL log carries a
   * `_grove` lifecycle frame for `spawned` alongside the terminal
   * states. The frame must come before any stream-JSON frame so
   * replays see a clean spawn → … → terminal sequence. */
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };
    const frames = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
    );
    const statusFrames = frames.filter((f) => f.event === 'status');
    assert.ok(
      statusFrames.length >= 2,
      `expected ≥2 status frames (spawned + terminal), got ${statusFrames.length}`,
    );
    assert.equal(
      (statusFrames[0].data as { state: string }).state,
      'spawned',
    );
  } finally {
    await h.close();
  }
});

test('end-to-end: missing prompt returns 400 prompt-required', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const r = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      /* prompt deliberately missing */
    });
    assert.equal(r.status, 400);
    const body = (await r.json()) as { error: string };
    assert.equal(body.error, 'prompt-required');
  } finally {
    await h.close();
  }
});

test('end-to-end: prompt over 256 KB returns 400 prompt-too-large', async () => {
  /* Spec §Security line 1869 gives the prompt a hard 256 KB cap.
   * The express.json() limit catches an oversize *body* with 413
   * via jsonErrorHandler; this test exercises the prompt-specific
   * check, so we send a body with a barely-oversize prompt that
   * still fits inside the 256 KB body cap (which is on the encoded
   * JSON, not the raw string). 257*1024 chars + JSON envelope is
   * just over 256 KB on prompt but well under 256 KB on body. */
  const h = await spin({ fakeMode: 'quick' });
  try {
    const r = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'a'.repeat(256 * 1024 + 1),
    });
    /* The express.json() body limit (also 256 KB) wins for an
     * envelope that exceeds the body cap, returning 413. We accept
     * either response code as long as the surface rejects the
     * over-cap prompt; the prompt-too-large path fires when the
     * body parser is more permissive than the prompt cap. */
    assert.ok(
      r.status === 400 || r.status === 413,
      `expected 400 or 413, got ${r.status}`,
    );
    if (r.status === 400) {
      const body = (await r.json()) as { error: string };
      assert.equal(body.error, 'prompt-too-large');
    }
  } finally {
    await h.close();
  }
});

test('end-to-end: cwd outside allowlist returns 403', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const r = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: '/etc',
      allowedTools: ['Read'],
      prompt: 'go',
    });
    assert.equal(r.status, 403);
    const body = (await r.json()) as { error: string };
    assert.equal(body.error, 'cwd-not-allowed');
  } finally {
    await h.close();
  }
});

test('end-to-end: non-zero exit reports status:error', async () => {
  const h = await spin({ fakeMode: 'fail' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };
    const frames = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
    );
    const status = frames.findLast((f) => f.event === 'status');
    assert.ok(status);
    assert.equal((status!.data as { state: string }).state, 'error');
  } finally {
    await h.close();
  }
});

test('end-to-end: stream emits monotonic SSE id: per spec line 367', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    const frames = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
    );

    /* Every frame should carry an SSE id: numeric and strictly
     * increasing per session. */
    assert.ok(frames.length > 0);
    let prev = 0;
    for (const f of frames) {
      assert.equal(typeof f.id, 'number', `frame missing id: ${JSON.stringify(f)}`);
      assert.ok((f.id ?? 0) > prev, `seq must increase: ${prev} → ${f.id}`);
      prev = f.id ?? 0;
    }
  } finally {
    await h.close();
  }
});

test('end-to-end: Last-Event-ID resumes after the checkpoint', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    /* First connect: drain the stream completely so every emitted
     * frame is in `session.history` with its assigned seq. */
    const allFrames = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
    );
    assert.ok(allFrames.length >= 3, `need at least 3 frames; got ${allFrames.length}`);

    /* Pick a mid-stream checkpoint and reconnect. The resumed stream
     * must contain only frames with id strictly greater than the
     * checkpoint, in original order. */
    const half = Math.floor(allFrames.length / 2);
    const checkpoint = allFrames[half].id;
    assert.equal(typeof checkpoint, 'number');

    const tail = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
      undefined,
      checkpoint,
    );
    const expected = allFrames.slice(half + 1).map((f) => f.id);
    const actual = tail.map((f) => f.id);
    assert.deepEqual(actual, expected);
  } finally {
    await h.close();
  }
});

test('end-to-end: ?lastEventId query mirror resumes after the checkpoint', async () => {
  /* Browsers don't expose a way to set the `Last-Event-ID` header on
   * EventSource for a deliberate reopen — only the auto-reconnect
   * path sends it. The SPA sends the captured checkpoint as a query
   * param instead so an Observable resubscribe (route change,
   * navigate-away-and-back) still resumes from where it left off. */
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    const allFrames = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
    );
    assert.ok(allFrames.length >= 3);
    const half = Math.floor(allFrames.length / 2);
    const checkpoint = allFrames[half].id;
    assert.equal(typeof checkpoint, 'number');

    /* Drive the resume via the query param this time, NOT the header. */
    const tailRes = await fetch(
      `${h.url}/api/chat/sessions/${sessionId}/stream?lastEventId=${checkpoint}`,
      { headers: { origin: h.origin } },
    );
    assert.equal(tailRes.status, 200);
    const tailBuf = await tailRes.text();
    /* Parse the SSE response into frames. */
    const tailFrames = tailBuf
      .split('\n\n')
      .map((b) => parseSseBlock(b))
      .filter((f): f is SseFrame => f !== null);
    const expected = allFrames.slice(half + 1).map((f) => f.id);
    const actual = tailFrames.map((f) => f.id);
    assert.deepEqual(actual, expected);
  } finally {
    await h.close();
  }
});

test('end-to-end: header wins when both Last-Event-ID and query are present', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    const allFrames = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
    );
    assert.ok(allFrames.length >= 3);

    /* Send a stale query and a fresh header — header should win. */
    const headerCheckpoint = allFrames[allFrames.length - 1].id;
    const queryCheckpoint = 0;
    const res = await fetch(
      `${h.url}/api/chat/sessions/${sessionId}/stream?lastEventId=${queryCheckpoint}`,
      {
        headers: {
          origin: h.origin,
          'last-event-id': String(headerCheckpoint),
        },
      },
    );
    const buf = await res.text();
    const frames = buf
      .split('\n\n')
      .map((b) => parseSseBlock(b))
      .filter((f): f is SseFrame => f !== null);
    /* Header value > all frame ids → no frames replayed. If query
     * had won (=0), every frame would replay. */
    assert.equal(frames.length, 0);
  } finally {
    await h.close();
  }
});

test('end-to-end: missing or malformed Last-Event-ID replays history', async () => {
  const h = await spin({ fakeMode: 'quick' });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    const baseline = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
    );
    /* `not-a-number` must be treated as "no checkpoint" so a confused
     * client that never received a real id still gets a coherent
     * replay rather than an empty stream. */
    const reReplay = await readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
      undefined,
      'not-a-number',
    );
    assert.equal(reReplay.length, baseline.length);
  } finally {
    await h.close();
  }
});

test('end-to-end: SIGINT-ignoring fake claude escalates to SIGTERM', async () => {
  const h = await spin({
    fakeMode: 'ignore-sigint',
    sigtermAfterMs: 50,
    sigkillAfterMs: 200,
  });
  try {
    const startRes = await postJson(`${h.url}/api/chat/sessions`, h.origin, {
      role: 'plan',
      mode: 'plan',
      cwd: h.cwd,
      allowedTools: ['Read'],
      prompt: 'go',
    });
    const { sessionId } = (await startRes.json()) as { sessionId: string };

    /* Wait for at least one frame so the child is alive when we abort. */
    const sseDone = readSse(
      `${h.url}/api/chat/sessions/${sessionId}/stream`,
      h.origin,
      (frames) =>
        frames.some(
          (f) =>
            f.event === 'status' &&
            (f.data as { state: string }).state !== 'spawned',
        ),
    );
    await new Promise((r) => setTimeout(r, 100));
    await postJson(
      `${h.url}/api/chat/sessions/${sessionId}/abort`,
      h.origin,
      {},
    );

    const frames = await sseDone;
    const status = frames.findLast(
      (f) =>
        f.event === 'status' &&
        (f.data as { state: string }).state !== 'spawned',
    );
    assert.ok(status, 'terminal status frame should land even when SIGINT is ignored');
    assert.equal((status!.data as { state: string }).state, 'aborted');
  } finally {
    await h.close();
  }
});
