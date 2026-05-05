/**
 * Unit tests for `SessionManager`. Spawn is stubbed via the
 * `spawnFn` injection point so abort timing is tested without
 * actually launching a child. Real-process integration lands in the
 * Phase 5.9 fake-claude script test.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import type { SpawnOptions } from 'node:child_process';

import {
  SessionManager,
  TooManyConcurrentError,
  type ChildProcessLike,
  type SessionFrame,
  type SpawnFn,
  type SpawnRequest,
} from './session-manager.js';

/* ── FakeChild stub ────────────────────────────────────────────── */

interface FakeChildOptions {
  /** Signals the fake will swallow. SIGKILL always exits. */
  ignore?: readonly NodeJS.Signals[];
  /** Delay (ms) between receiving a signal and emitting 'exit'. */
  exitDelayMs?: number;
}

class FakeChild extends EventEmitter implements ChildProcessLike {
  pid: number | undefined = 12345;
  killed = false;
  stdoutStream = new Readable({ read() {} });
  stderrStream = new Readable({ read() {} });
  readonly signals: NodeJS.Signals[] = [];
  private exited = false;
  private readonly ignore: ReadonlySet<NodeJS.Signals>;
  private readonly exitDelayMs: number;

  constructor(opts: FakeChildOptions = {}) {
    super();
    this.ignore = new Set(opts.ignore ?? []);
    this.exitDelayMs = opts.exitDelayMs ?? 0;
  }

  get stdout(): NodeJS.ReadableStream {
    return this.stdoutStream;
  }

  get stderr(): NodeJS.ReadableStream {
    return this.stderrStream;
  }

  kill(signal: NodeJS.Signals | number = 'SIGTERM'): boolean {
    if (this.exited) return false;
    const sig = (typeof signal === 'string' ? signal : 'SIGTERM') as NodeJS.Signals;
    this.signals.push(sig);
    /* Mirror Node's real ChildProcess: `killed` flips to true on any
     * successful signal delivery — even an ignored one. The manager
     * must NOT use that flag to decide whether to escalate. */
    this.killed = true;
    /* SIGKILL always wins. Ignored signals are recorded but don't
     * actually exit the process. */
    if (sig !== 'SIGKILL' && this.ignore.has(sig)) return true;
    const fire = (): void => {
      if (this.exited) return;
      this.exited = true;
      this.emit('exit', null, sig);
    };
    if (this.exitDelayMs > 0) setTimeout(fire, this.exitDelayMs);
    else setImmediate(fire);
    return true;
  }

  emitStdout(text: string): void {
    this.stdoutStream.push(text);
  }

  endStdout(): void {
    this.stdoutStream.push(null);
  }

  /** Force a clean exit without a signal (claude finished its run). */
  exitClean(code = 0): void {
    if (this.exited) return;
    this.exited = true;
    this.endStdout();
    this.emit('exit', code, null);
  }
}

/* ── Helpers ───────────────────────────────────────────────────── */

const REQ: SpawnRequest = {
  prompt: 'go',
  mode: 'plan',
  allowedTools: ['Read'],
  cwd: '/work/grove',
  mcpConfigPath: '/tmp/mcp.json',
  role: 'plan',
};

function makeManager(
  fakes: FakeChild[],
  overrides: ConstructorParameters<typeof SessionManager>[0] = {},
): { manager: SessionManager; spawned: FakeChild[] } {
  const queue = [...fakes];
  const spawned: FakeChild[] = [];
  const spawnFn: SpawnFn = (
    _command: string,
    _args: readonly string[],
    _options: SpawnOptions,
  ) => {
    const child = queue.shift();
    if (!child) throw new Error('FakeChild queue exhausted');
    spawned.push(child);
    return child;
  };
  return {
    manager: new SessionManager({
      command: '/fake/claude',
      parentEnv: { PATH: '/usr/bin' },
      spawnFn,
      sigtermAfterMs: 20,
      sigkillAfterMs: 50,
      wallClockMs: 30_000,
      ...overrides,
    }),
    spawned,
  };
}

function collectFrames(emitter: EventEmitter): SessionFrame[] {
  const frames: SessionFrame[] = [];
  emitter.on('frame', (f: SessionFrame) => frames.push(f));
  return frames;
}

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/* ── Spawn / lifecycle ─────────────────────────────────────────── */

test('spawn returns a managed session with running status', () => {
  const { manager } = makeManager([new FakeChild()]);
  const session = manager.spawn(REQ);
  assert.equal(session.meta.status, 'running');
  assert.equal(session.meta.role, 'plan');
  assert.equal(session.meta.cwd, '/work/grove');
  assert.match(session.id, /^s-\d+$/);
});

test('spawn assigns unique session ids', () => {
  const { manager } = makeManager([new FakeChild(), new FakeChild()]);
  const a = manager.spawn(REQ);
  const b = manager.spawn(REQ);
  assert.notEqual(a.id, b.id);
});

test('list returns all spawned sessions', () => {
  const { manager } = makeManager([new FakeChild(), new FakeChild()]);
  manager.spawn(REQ);
  manager.spawn(REQ);
  assert.equal(manager.list().length, 2);
});

test('get returns undefined for unknown id', () => {
  const { manager } = makeManager([]);
  assert.equal(manager.get('nope'), undefined);
});

/* ── stdout JSONL parsing ──────────────────────────────────────── */

test('parses each non-empty stdout line as a JSON frame', async () => {
  const fake = new FakeChild();
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  const frames = collectFrames(session.emitter);
  fake.emitStdout('{"type":"system","subtype":"init"}\n');
  fake.emitStdout('{"type":"assistant"}\n\n');
  await sleep(5);
  assert.equal(frames.length, 2);
  assert.deepEqual(frames[0].data, { type: 'system', subtype: 'init' });
  assert.deepEqual(frames[1].data, { type: 'assistant' });
});

test('drops malformed JSON lines silently', async () => {
  const fake = new FakeChild();
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  const frames = collectFrames(session.emitter);
  fake.emitStdout('not-json\n');
  fake.emitStdout('{"type":"ok"}\n');
  await sleep(5);
  assert.equal(frames.length, 1);
  assert.deepEqual(frames[0].data, { type: 'ok' });
});

test('history mirrors emitted frames in order', async () => {
  const fake = new FakeChild();
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  fake.emitStdout('{"a":1}\n');
  fake.emitStdout('{"a":2}\n');
  await sleep(5);
  assert.equal(session.history.length, 2);
  assert.deepEqual(session.history[0].data, { a: 1 });
  assert.deepEqual(session.history[1].data, { a: 2 });
});

/* ── Abort chain ───────────────────────────────────────────────── */

test('abort sends SIGINT immediately', async () => {
  const fake = new FakeChild({ exitDelayMs: 0 });
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  void manager.abort(session.id);
  /* Wait a microtask so kill('SIGINT') has been called. */
  await sleep(0);
  assert.equal(fake.signals[0], 'SIGINT');
});

test('clean SIGINT exit does not escalate to SIGTERM/SIGKILL', async () => {
  const fake = new FakeChild({ exitDelayMs: 0 }); // exits on first signal
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  await manager.abort(session.id);
  await sleep(80); // longer than sigkillAfterMs (50)
  assert.deepEqual(fake.signals, ['SIGINT']);
});

test('SIGINT-ignoring child receives SIGTERM after grace', async () => {
  const fake = new FakeChild({ ignore: ['SIGINT'] });
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  await manager.abort(session.id);
  await sleep(60);
  assert.ok(fake.signals.includes('SIGINT'));
  assert.ok(fake.signals.includes('SIGTERM'));
});

test('SIGINT+SIGTERM-ignoring child receives SIGKILL', async () => {
  const fake = new FakeChild({ ignore: ['SIGINT', 'SIGTERM'] });
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  await manager.abort(session.id);
  await sleep(80);
  assert.ok(fake.signals.includes('SIGINT'));
  assert.ok(fake.signals.includes('SIGTERM'));
  assert.ok(fake.signals.includes('SIGKILL'));
});

test('abort sets meta.status to aborted before child exit', async () => {
  const fake = new FakeChild({ exitDelayMs: 30 });
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  void manager.abort(session.id);
  await sleep(0);
  assert.equal(session.meta.status, 'aborted');
});

test('abort emits synthetic status frame on exit', async () => {
  const fake = new FakeChild({ exitDelayMs: 0 });
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  const frames = collectFrames(session.emitter);
  await manager.abort(session.id);
  const status = frames.find((f) => f.event === 'status');
  assert.ok(status, 'status frame should exist');
  const data = status!.data as { state: string };
  assert.equal(data.state, 'aborted');
});

test('abort is idempotent (second call is a no-op)', async () => {
  const fake = new FakeChild({ exitDelayMs: 5 });
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  void manager.abort(session.id);
  await manager.abort(session.id);
  await sleep(80);
  /* Only one SIGINT was sent. */
  const sigints = fake.signals.filter((s) => s === 'SIGINT');
  assert.equal(sigints.length, 1);
});

test('abort on unknown session is a no-op', async () => {
  const { manager } = makeManager([]);
  await manager.abort('does-not-exist');
});

test('abort returns once the child has exited', async () => {
  const fake = new FakeChild({ exitDelayMs: 10 });
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  const before = Date.now();
  await manager.abort(session.id);
  const elapsed = Date.now() - before;
  assert.ok(elapsed >= 5, `expected ≥5ms, got ${elapsed}ms`);
});

test('clean child exit before abort sets status to done', async () => {
  const fake = new FakeChild();
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  fake.exitClean(0);
  await sleep(5);
  assert.equal(session.meta.status, 'done');
});

test('non-zero exit without abort sets status to error', async () => {
  const fake = new FakeChild();
  const { manager } = makeManager([fake]);
  const session = manager.spawn(REQ);
  fake.exitClean(1);
  await sleep(5);
  assert.equal(session.meta.status, 'error');
});

/* ── Resource caps: concurrency / wall clock / stdout ─────────── */

test('5th concurrent spawn throws TooManyConcurrentError', () => {
  const { manager } = makeManager([
    new FakeChild(),
    new FakeChild(),
    new FakeChild(),
    new FakeChild(),
    new FakeChild(),
  ]);
  manager.spawn(REQ);
  manager.spawn(REQ);
  manager.spawn(REQ);
  manager.spawn(REQ);
  assert.throws(() => manager.spawn(REQ), TooManyConcurrentError);
});

test('TooManyConcurrentError carries running and cap counts', () => {
  const { manager } = makeManager(
    Array.from({ length: 3 }, () => new FakeChild()),
    { maxConcurrent: 2 },
  );
  manager.spawn(REQ);
  manager.spawn(REQ);
  try {
    manager.spawn(REQ);
    assert.fail('expected throw');
  } catch (err) {
    assert.ok(err instanceof TooManyConcurrentError);
    assert.equal(err.running, 2);
    assert.equal(err.cap, 2);
  }
});

test('cap counts only running sessions, not terminated ones', async () => {
  const fakes = Array.from({ length: 5 }, () => new FakeChild());
  const { manager, spawned } = makeManager(fakes);
  manager.spawn(REQ);
  manager.spawn(REQ);
  manager.spawn(REQ);
  manager.spawn(REQ);
  /* First session exits cleanly → frees a slot. */
  spawned[0].exitClean(0);
  await sleep(5);
  assert.doesNotThrow(() => manager.spawn(REQ));
});

test('configurable concurrent cap', () => {
  const { manager } = makeManager([new FakeChild(), new FakeChild()], {
    maxConcurrent: 1,
  });
  manager.spawn(REQ);
  assert.throws(() => manager.spawn(REQ), TooManyConcurrentError);
});

/* ── AskUserQuestion is always disallowed at the spawn boundary ── */

interface CapturedSpawn {
  argv: readonly string[];
  cwd: string | undefined;
  env: NodeJS.ProcessEnv;
}

function captureSpawn(): {
  manager: SessionManager;
  captured: CapturedSpawn[];
} {
  const captured: CapturedSpawn[] = [];
  const spawnFn: SpawnFn = (_command, args, opts) => {
    captured.push({
      argv: [...args],
      cwd: typeof opts.cwd === 'string' ? opts.cwd : undefined,
      env: opts.env ?? {},
    });
    return new FakeChild();
  };
  const manager = new SessionManager({
    command: '/fake',
    parentEnv: { PATH: '/usr/bin' },
    spawnFn,
  });
  return { manager, captured };
}

function disallowedToolsOf(argv: readonly string[]): string[] {
  const idx = argv.indexOf('--disallowedTools');
  if (idx === -1) return [];
  return (argv[idx + 1] ?? '').split(',');
}

test('every spawn forces AskUserQuestion onto --disallowedTools', () => {
  const { manager, captured } = captureSpawn();
  manager.spawn(REQ);
  assert.equal(captured.length, 1);
  assert.ok(disallowedToolsOf(captured[0].argv).includes('AskUserQuestion'));
});

test('caller-supplied disallowedTools are merged with AskUserQuestion', () => {
  const { manager, captured } = captureSpawn();
  manager.spawn({
    ...REQ,
    disallowedTools: ['Bash', 'WebFetch'],
  });
  const tools = disallowedToolsOf(captured[0].argv).sort();
  assert.deepEqual(tools, ['AskUserQuestion', 'Bash', 'WebFetch'].sort());
});

test('caller cannot omit AskUserQuestion via empty disallowedTools', () => {
  const { manager, captured } = captureSpawn();
  manager.spawn({
    ...REQ,
    disallowedTools: [],
  });
  assert.ok(disallowedToolsOf(captured[0].argv).includes('AskUserQuestion'));
});

/* Wall-clock cap. We model the 30-min real cap via wallClockMs=30 in
 * tests so the suite stays fast. */
test('wall-clock cap flips status to timeout and SIGTERMs', async () => {
  const fake = new FakeChild({ ignore: ['SIGTERM'] });
  const { manager } = makeManager([fake], { wallClockMs: 30 });
  const session = manager.spawn(REQ);
  await sleep(60);
  assert.equal(session.meta.status, 'timeout');
  assert.ok(fake.signals.includes('SIGTERM'));
  /* Wall-clock skips SIGINT — straight to SIGTERM. */
  assert.equal(fake.signals.includes('SIGINT'), false);
});

test('wall-clock SIGTERM-ignoring child receives SIGKILL', async () => {
  const fake = new FakeChild({ ignore: ['SIGTERM'] });
  const { manager } = makeManager([fake], {
    wallClockMs: 20,
    sigkillAfterMs: 30,
  });
  manager.spawn(REQ);
  await sleep(80);
  assert.ok(fake.signals.includes('SIGTERM'));
  assert.ok(fake.signals.includes('SIGKILL'));
});

test('clean exit before wall clock does not trigger timeout', async () => {
  const fake = new FakeChild();
  const { manager } = makeManager([fake], { wallClockMs: 100 });
  const session = manager.spawn(REQ);
  fake.exitClean(0);
  await sleep(150);
  assert.equal(session.meta.status, 'done');
  assert.equal(fake.signals.length, 0);
});

test('terminal frame for a timed-out session has state:timeout', async () => {
  const fake = new FakeChild();
  const { manager } = makeManager([fake], {
    wallClockMs: 20,
    sigkillAfterMs: 10,
  });
  const session = manager.spawn(REQ);
  const frames = collectFrames(session.emitter);
  await sleep(80);
  const status = frames.find((f) => f.event === 'status');
  assert.ok(status, 'expected status frame');
  const data = status!.data as { state: string };
  assert.equal(data.state, 'timeout');
});

/* Stdout buffer cap. Each frame is a small JSON object; we tune
 * stdoutCapBytes so a handful of frames trips the bound. */
test('stdout cap drops oldest frames once exceeded', async () => {
  const fake = new FakeChild();
  /* Cap at 30 bytes; each '{"i":N}' is ~7 bytes → ~4 frames fit. */
  const { manager } = makeManager([fake], { stdoutCapBytes: 30 });
  const session = manager.spawn(REQ);
  for (let i = 0; i < 20; i++) fake.emitStdout(`{"i":${i}}\n`);
  await sleep(10);
  assert.ok(
    session.history.length < 20,
    `expected history to be trimmed, got ${session.history.length}`,
  );
  /* Latest frame is preserved. */
  const last = session.history[session.history.length - 1];
  assert.deepEqual(last.data, { i: 19 });
});

test('stdout cap below default does not affect small streams', async () => {
  const fake = new FakeChild();
  const { manager } = makeManager([fake]); // default 50 MB
  const session = manager.spawn(REQ);
  fake.emitStdout('{"a":1}\n');
  fake.emitStdout('{"a":2}\n');
  fake.emitStdout('{"a":3}\n');
  await sleep(5);
  assert.equal(session.history.length, 3);
});
