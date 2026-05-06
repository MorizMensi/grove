/**
 * Session manager: spawns `claude -p` on demand using the pure argv
 * builder in `claude-runner.ts`, parses stream-JSON output line by
 * line, and exposes a per-session EventEmitter that the SSE route
 * pipes to the browser. Single place where chat sessions become
 * stateful — everything below is pure or per-request, and everything
 * above is a thin SSE wrap.
 *
 * Three contracts that matter:
 *
 *   1. Resource caps. At most 4 concurrent **running** sessions
 *      (overflow throws `TooManyConcurrentError`; the route turns
 *      that into 429); 30-minute wall clock per session (emit a
 *      synthetic `event:status data:{state:"timeout"}` frame and
 *      SIGTERM the child); 50 MB rolling stdout buffer per session
 *      (oldest frames drop once exceeded — the durable copy lives in
 *      the JSONL cache that lands in Phase 5.6).
 *
 *   2. Abort chain. `abort(id)` sends SIGINT, schedules SIGTERM at
 *      +2 s if the child is still alive, and SIGKILL at +5 s. The
 *      child's exit handler emits `event:status data:{state:"aborted"}`
 *      and closes the stream. Cancelled cleanly if the process exits
 *      sooner.
 *
 *   3. JSONL parsing. stdout is split on newlines; each non-empty
 *      line is `JSON.parse`'d; malformed lines are dropped. claude
 *      emits one whole JSON object per line so partial-frame recovery
 *      isn't needed.
 */
import {
  spawn as defaultSpawn,
  type ChildProcess,
  type SpawnOptions,
} from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createInterface } from 'node:readline';

import {
  buildSpawnPlan,
  type SpawnRequest as RunnerSpawnRequest,
} from './claude-runner.js';
import type { ChatSession, SessionStatus } from './session-types.js';

/* ── Public surface ─────────────────────────────────────────────── */

export interface SpawnRequest extends RunnerSpawnRequest {
  /** Role label written to session meta — distinct from claude argv. */
  role: string;
}

export interface SessionFrame {
  /** SSE event name; absent → default 'message' frame. */
  event?: string;
  data: unknown;
  /**
   * Monotonic per-session sequence number, assigned by the manager at
   * emit time. The chat router writes it as the SSE `id:` field so
   * EventSource sets `lastEventId` automatically; on reconnect the
   * client's `Last-Event-ID` header lets the router replay only frames
   * with `seq > lastEventId`.
   *
   * Stable across `trimHistoryToCap` drops — the counter never rolls
   * back, so a 50 MB rolling buffer that drops old frames still gives
   * a client with a stale Last-Event-ID a coherent resume (it gets the
   * oldest *retained* frame onwards; the gap is real but the seq
   * numbers don't lie).
   */
  seq?: number;
}

/** Subset of `child_process.ChildProcess` we actually use. Lets tests
 * stub spawn without faking the full Node surface. */
export interface ChildProcessLike extends EventEmitter {
  pid?: number | undefined;
  stdout: NodeJS.ReadableStream | null;
  stderr: NodeJS.ReadableStream | null;
  killed: boolean;
  kill(signal?: NodeJS.Signals | number): boolean;
}

export type SpawnFn = (
  command: string,
  args: readonly string[],
  options: SpawnOptions,
) => ChildProcessLike;

export interface ManagedSession {
  readonly id: string;
  readonly meta: ChatSession;
  readonly emitter: EventEmitter;
  /** Bounded, in-memory replay buffer. Latest at the end. */
  readonly history: readonly SessionFrame[];
  /** Triggers SIGINT → +2s SIGTERM → +5s SIGKILL. Idempotent. */
  abort(): Promise<void>;
}

export interface SessionManagerOptions {
  /** Override for the claude executable. Tests pass a fake script. */
  command?: string;
  /** Override for the env handed to `scrubEnv`. Defaults to process.env. */
  parentEnv?: NodeJS.ProcessEnv;
  /** Injection point for tests. Defaults to node's `child_process.spawn`. */
  spawnFn?: SpawnFn;
  /** Concurrent-running cap. Default 4. */
  maxConcurrent?: number;
  /** Wall-clock cap per session. Default 30 minutes. */
  wallClockMs?: number;
  /** In-memory rolling stdout cap per session. Default 50 MB. */
  stdoutCapBytes?: number;
  /** SIGTERM delay after SIGINT during abort. Default 2 s. */
  sigtermAfterMs?: number;
  /** SIGKILL delay after SIGINT during abort. Default 5 s. */
  sigkillAfterMs?: number;
  /** Used by tests to skew Date.now() in `meta.startedAt`. */
  now?: () => Date;
}

export class TooManyConcurrentError extends Error {
  readonly kind = 'too-many-concurrent';
  constructor(public readonly running: number, public readonly cap: number) {
    super(`too-many-concurrent: ${running} >= ${cap}`);
    this.name = 'TooManyConcurrentError';
  }
}

/* ── Defaults ──────────────────────────────────────────────────── */

const DEFAULT_MAX_CONCURRENT = 4;
const DEFAULT_WALL_CLOCK_MS = 30 * 60 * 1000;
const DEFAULT_STDOUT_CAP_BYTES = 50 * 1024 * 1024;
const DEFAULT_SIGTERM_AFTER_MS = 2_000;
const DEFAULT_SIGKILL_AFTER_MS = 5_000;

/* ── Implementation ────────────────────────────────────────────── */

interface InternalSession {
  meta: ChatSession;
  emitter: EventEmitter;
  history: SessionFrame[];
  bytesBuffered: number;
  /** Next seq to stamp onto an emitted frame. Starts at 1. */
  nextSeq: number;
  child: ChildProcessLike;
  /** Total wall-clock timer; cleared on natural exit / abort. */
  wallTimer: NodeJS.Timeout | null;
  /** Active abort timers; cleared on early exit. */
  abortTimers: NodeJS.Timeout[];
  abortStarted: boolean;
  done: boolean;
  exitCode?: number;
  /** Resolved on natural or signaled exit. */
  exited: Promise<void>;
}

export class SessionManager {
  private readonly sessions = new Map<string, InternalSession>();
  private readonly reserved = new Set<string>();
  private nextId = 1;
  private readonly opts: Required<
    Pick<
      SessionManagerOptions,
      | 'maxConcurrent'
      | 'wallClockMs'
      | 'stdoutCapBytes'
      | 'sigtermAfterMs'
      | 'sigkillAfterMs'
    >
  > & {
    command?: string;
    parentEnv?: NodeJS.ProcessEnv;
    spawnFn: SpawnFn;
    now: () => Date;
  };

  constructor(options: SessionManagerOptions = {}) {
    this.opts = {
      command: options.command,
      parentEnv: options.parentEnv,
      spawnFn:
        options.spawnFn ??
        ((cmd, args, opts) =>
          defaultSpawn(cmd, [...args], opts) as unknown as ChildProcessLike),
      maxConcurrent: options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT,
      wallClockMs: options.wallClockMs ?? DEFAULT_WALL_CLOCK_MS,
      stdoutCapBytes: options.stdoutCapBytes ?? DEFAULT_STDOUT_CAP_BYTES,
      sigtermAfterMs: options.sigtermAfterMs ?? DEFAULT_SIGTERM_AFTER_MS,
      sigkillAfterMs: options.sigkillAfterMs ?? DEFAULT_SIGKILL_AFTER_MS,
      now: options.now ?? (() => new Date()),
    };
  }

  /** Number of sessions whose status is `spawned` or `running`. */
  get running(): number {
    let n = 0;
    for (const s of this.sessions.values()) {
      if (s.meta.status === 'spawned' || s.meta.status === 'running') n++;
    }
    return n;
  }

  /**
   * Total slots currently in use: live sessions + reservations that
   * haven't yet been turned into spawns. Reservations count because
   * the chat-router's per-session context factory (ask-bridge socket
   * + mcp-config tmpfile) is async, so under load four concurrent
   * POST /sessions can all hold reservations before any reaches
   * `spawn()`. Counting reservations here closes that race.
   */
  get reservedAndRunning(): number {
    return this.running + this.reserved.size;
  }

  list(): readonly ManagedSession[] {
    return Array.from(this.sessions.values()).map((s) => this.toManaged(s));
  }

  get(id: string): ManagedSession | undefined {
    const s = this.sessions.get(id);
    return s ? this.toManaged(s) : undefined;
  }

  /**
   * Reserve a session id without yet spawning. Used by the chat-router
   * so the per-session ask-bridge socket and mcp-config tmpfile can
   * be created with the canonical id before `spawn()` runs (claude
   * needs the mcp-config in argv, which is built from the SpawnRequest).
   *
   * Throws `TooManyConcurrentError` when the slot count (live +
   * already-reserved) is already at the cap. The router catches and
   * returns 429 before doing the async context-factory work.
   *
   * The caller MUST follow up with either `spawn(req, { id })` or
   * `releaseId(id)`.
   */
  reserveId(): string {
    if (this.reservedAndRunning >= this.opts.maxConcurrent) {
      throw new TooManyConcurrentError(
        this.reservedAndRunning,
        this.opts.maxConcurrent,
      );
    }
    const id = this.allocateId();
    this.reserved.add(id);
    return id;
  }

  /** Release a previously reserved id without spawning. Idempotent. */
  releaseId(id: string): void {
    this.reserved.delete(id);
  }

  /**
   * Spawn a new claude session. Throws `TooManyConcurrentError` when
   * the concurrency cap is reached. The caller is expected to map the
   * error to a 429.
   */
  spawn(req: SpawnRequest, opts?: { id?: string }): ManagedSession {
    if (this.running >= this.opts.maxConcurrent) {
      if (opts?.id) this.reserved.delete(opts.id);
      throw new TooManyConcurrentError(this.running, this.opts.maxConcurrent);
    }

    const plan = buildSpawnPlan(
      {
        prompt: req.prompt,
        mode: req.mode,
        allowedTools: req.allowedTools,
        disallowedTools: req.disallowedTools,
        systemPromptAddendum: req.systemPromptAddendum,
        cwd: req.cwd,
        mcpConfigPath: req.mcpConfigPath,
      },
      {
        command: this.opts.command,
        parentEnv: this.opts.parentEnv,
      },
    );

    const id = opts?.id ?? this.allocateId();
    this.reserved.delete(id);
    const child = this.opts.spawnFn(plan.command, plan.argv, {
      cwd: plan.cwd,
      env: plan.env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const startedAt = this.opts.now().toISOString();
    const meta: ChatSession = {
      id,
      cwd: plan.cwd,
      role: req.role,
      mode: req.mode,
      status: 'spawned',
      startedAt,
    };

    const emitter = new EventEmitter();
    let resolveExit!: () => void;
    const exited = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });

    const session: InternalSession = {
      meta,
      emitter,
      history: [],
      bytesBuffered: 0,
      nextSeq: 1,
      child,
      wallTimer: null,
      abortTimers: [],
      abortStarted: false,
      done: false,
      exited,
    };
    this.sessions.set(id, session);

    /* stdout: line-buffered JSONL → frames. */
    if (child.stdout) {
      const rl = createInterface({
        input: child.stdout,
        crlfDelay: Infinity,
      });
      rl.on('line', (line) => this.handleStdoutLine(session, line));
    }

    /* stderr is captured silently for now. Phase 5.6 lands the JSONL
     * cache where stderr goes alongside the meta sidecar. */
    if (child.stderr) {
      child.stderr.on('data', () => {
        /* swallowed in v1; surfaced via meta.status='error' on bad exit */
      });
    }

    child.on('error', (err: unknown) => {
      this.finish(session, 'error', undefined, errorToMessage(err));
      resolveExit();
    });
    child.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
      session.exitCode = code ?? undefined;
      const finalStatus = decideExitStatus(session, code, signal);
      const message = exitMessage(code, signal);
      this.finish(session, finalStatus, code ?? undefined, message);
      resolveExit();
    });

    /* Wall-clock cap. SIGTERM (no SIGINT first) once exceeded; SIGKILL
     * grace follows the same timer the abort path uses so a stuck
     * child is force-killed at +sigkillAfterMs after SIGTERM. The
     * synthetic status:timeout frame is emitted by the exit handler
     * once meta.status has been flipped — keeps "exactly one terminal
     * frame per session" as the wire contract.
     *
     * `session.done` (set by the exit handler) gates escalation, not
     * `child.killed`: Node flips `killed=true` on any signal delivery
     * regardless of whether the child actually exited, so an ignored
     * SIGTERM would otherwise prevent SIGKILL from firing. */
    session.wallTimer = setTimeout(() => {
      session.wallTimer = null;
      if (session.done) return;
      session.meta.status = 'timeout';
      safeKill(session.child, 'SIGTERM');
      const killAt = setTimeout(() => {
        if (!session.done) safeKill(session.child, 'SIGKILL');
      }, this.opts.sigkillAfterMs);
      session.abortTimers.push(killAt);
    }, this.opts.wallClockMs);

    /* Mark running once the child is alive. */
    session.meta.status = 'running';

    return this.toManaged(session);
  }

  /** Idempotent abort. Resolves once the child has exited (or KILL). */
  async abort(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    if (session.done) return;
    if (session.abortStarted) {
      await session.exited;
      return;
    }
    session.abortStarted = true;
    session.meta.status = 'aborted';

    /* SIGINT now. */
    safeKill(session.child, 'SIGINT');

    /* SIGTERM at +sigtermAfterMs. Escalation is gated on
     * `session.done` (set by the exit handler), not `child.killed`:
     * Node flips `killed=true` on any signal delivery regardless of
     * whether the child actually exited, so a SIGINT-ignoring child
     * would otherwise short-circuit the rest of the chain. */
    const termAt = setTimeout(() => {
      if (!session.done) safeKill(session.child, 'SIGTERM');
    }, this.opts.sigtermAfterMs);

    /* SIGKILL at +sigkillAfterMs (relative to abort start). */
    const killAt = setTimeout(() => {
      if (!session.done) safeKill(session.child, 'SIGKILL');
    }, this.opts.sigkillAfterMs);

    session.abortTimers.push(termAt, killAt);

    await session.exited;
  }

  /** Test-only helper: aborts every running session and waits. */
  async shutdown(): Promise<void> {
    const live = Array.from(this.sessions.values()).filter((s) => !s.done);
    await Promise.all(live.map((s) => this.abort(s.meta.id)));
  }

  /**
   * Inject a synthetic frame onto the session's SSE wire as if it had
   * come from claude's stdout. Used by the grove-ask bridge to relay
   * question frames so they land in `history` and survive reconnect
   * via the replay loop in `GET /sessions/:id/stream`.
   *
   * Returns false if the session is unknown or already terminal (the
   * caller should drop the frame; the question is moot once the run
   * has ended).
   */
  injectFrame(id: string, frame: SessionFrame): boolean {
    const session = this.sessions.get(id);
    if (!session || session.done) return false;
    this.emitFrame(session, frame);
    return true;
  }

  /* ── Internals ─────────────────────────────────────────────── */

  private allocateId(): string {
    let n = this.nextId++;
    while (this.sessions.has(`s-${n}`) || this.reserved.has(`s-${n}`)) {
      n = ++this.nextId;
    }
    return `s-${n}`;
  }

  private handleStdoutLine(session: InternalSession, line: string): void {
    if (session.done) return;
    const trimmed = line.trim();
    if (trimmed.length === 0) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return;
    }
    this.emitFrame(session, { data: parsed }, byteLengthOf(trimmed));
  }

  private emitFrame(
    session: InternalSession,
    frame: SessionFrame,
    addedBytes: number = byteLengthOf(JSON.stringify(frame.data)),
  ): void {
    const stamped: SessionFrame = { ...frame, seq: session.nextSeq++ };
    session.history.push(stamped);
    session.bytesBuffered += addedBytes;
    this.trimHistoryToCap(session);
    session.emitter.emit('frame', stamped);
  }

  private trimHistoryToCap(session: InternalSession): void {
    while (
      session.bytesBuffered > this.opts.stdoutCapBytes &&
      session.history.length > 1
    ) {
      const dropped = session.history.shift();
      if (!dropped) break;
      const droppedBytes = byteLengthOf(JSON.stringify(dropped.data));
      session.bytesBuffered = Math.max(
        0,
        session.bytesBuffered - droppedBytes,
      );
    }
  }

  private finish(
    session: InternalSession,
    status: SessionStatus,
    exitCode: number | undefined,
    message: string,
  ): void {
    if (session.done) return;
    session.done = true;

    /* Cancel pending wall/abort timers — child has already exited. */
    if (session.wallTimer) {
      clearTimeout(session.wallTimer);
      session.wallTimer = null;
    }
    for (const t of session.abortTimers) clearTimeout(t);
    session.abortTimers = [];

    session.meta.status = status;
    session.meta.endedAt = this.opts.now().toISOString();
    if (exitCode !== undefined) session.meta.exitCode = exitCode;
    const startMs = Date.parse(session.meta.startedAt);
    const endMs = Date.parse(session.meta.endedAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
      session.meta.durationMs = endMs - startMs;
    }

    /* Synthetic terminal status. Done/aborted/timeout/error all get
     * the same shape so the client reducer routes via state value.
     * Timeout overrides the bare exit-signal message with the spec's
     * user-facing wording (design §1477) so the run-header banner
     * names the wall clock instead of the SIGTERM that delivered it. */
    const finalMessage =
      status === 'timeout'
        ? formatTimeoutMessage(this.opts.wallClockMs)
        : message;
    this.emitFrame(session, {
      event: 'status',
      data: {
        state: status,
        ...(exitCode !== undefined ? { exitCode } : {}),
        ...(finalMessage ? { message: finalMessage } : {}),
      },
    });
    session.emitter.emit('end');
  }

  /* ── Managed-view factory ──────────────────────────────────── */

  private toManaged(s: InternalSession): ManagedSession {
    return {
      id: s.meta.id,
      meta: s.meta,
      emitter: s.emitter,
      history: s.history,
      abort: () => this.abort(s.meta.id),
    };
  }
}

/* ── Helpers ───────────────────────────────────────────────────── */

function byteLengthOf(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

function safeKill(child: ChildProcessLike, signal: NodeJS.Signals): void {
  try {
    child.kill(signal);
  } catch {
    /* Signaling a dead child throws ESRCH on some platforms. */
  }
}

function decideExitStatus(
  session: InternalSession,
  code: number | null,
  signal: NodeJS.Signals | null,
): SessionStatus {
  if (session.meta.status === 'timeout') return 'timeout';
  if (session.abortStarted) return 'aborted';
  if (signal) return 'aborted';
  if (code === 0) return 'done';
  return 'error';
}

function exitMessage(
  code: number | null,
  signal: NodeJS.Signals | null,
): string {
  if (signal) return `terminated by ${signal}`;
  if (code === 0) return 'exited cleanly';
  if (code === null) return 'exited with no code';
  return `exited with code ${code}`;
}

/* Format the spec-compliant wall-clock timeout message (design §1477).
 * The wall clock is configurable for tests; tiny overrides round to
 * zero minutes, in which case we fall back to the unparameterised
 * wording so a 100ms-cap test reads sensibly. */
function formatTimeoutMessage(wallClockMs: number): string {
  const minutes = Math.round(wallClockMs / 60_000);
  if (minutes >= 1) {
    return `Run hit the ${minutes}-minute wall clock and was terminated.`;
  }
  return 'Run hit the wall clock and was terminated.';
}

function errorToMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}
