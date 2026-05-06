/**
 * Express router for the `/api/chat/*` surface. Mounted by
 * `server/index.ts` only when `--allow-chat` is set; the require-chat
 * gate inside still returns **404** (not 403) when the flag is absent,
 * so a passive attacker cannot fingerprint a chat-disabled instance by
 * the response code. The same posture is applied to the SPA route
 * guard so `/chat` and `/api/chat/*` look identical to "not built".
 *
 * Gate stack mirrors `documents.ts`:
 *   requireChat(allowChat) → csrfOrigin → route-local body parser
 *   → jsonErrorHandler → handler.
 *
 * The session-related routes have two implementations:
 *
 *   - When `sessionManager` and `jsonlLog` are passed, routes drive a
 *     real `claude -p` spawn through `SessionManager` and persist
 *     every frame to `~/.cache/grove-chat/<sid>.jsonl`. This is the
 *     production wiring (Phase 5.8).
 *
 *   - Otherwise (the path used by the gate-order regression suite and
 *     existing screenshots of the Phase-4 backend) routes replay a
 *     recorded JSONL fixture. The wire shape is identical so the
 *     frontend can't tell.
 */
import express, {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { EventEmitter } from 'node:events';

import type { AskBridge } from './ask-bridge.js';
import { csrfOrigin } from './chat-csrf.js';
import type { CwdAllowlist } from './cwd-allowlist.js';
import type { JsonlLog, LogFrame } from './jsonl-log.js';
import {
  TooManyConcurrentError,
  type ManagedSession,
  type SessionFrame,
  type SessionManager,
  type SpawnRequest,
} from './session-manager.js';
import type { ChatSession } from './session-types.js';
import type {
  PermissionMode,
  RunHeader,
} from '../../shared/types/chat.js';

export interface ChatRouterOptions {
  allowChat: boolean;
  /** Required when allowChat is true. Used by future routes to gate cwd. */
  cwdAllowlist?: CwdAllowlist;
  /** Default cwd to surface in `GET /api/chat/cwds`. */
  defaultCwd?: string;
  /**
   * Per-frame cadence for the mock SSE stream. Production swaps to a
   * real claude spawn; the mock paces frames so the streaming caret in
   * the UI has something to render against.
   */
  streamTickMs?: number;
  /**
   * Real-mode dependency. When provided alongside `jsonlLog`, the
   * session-related routes drive a real `claude -p` spawn instead of
   * the canned fixture. Phase 5.8+.
   */
  sessionManager?: SessionManager;
  /** Real-mode dependency. See `sessionManager`. */
  jsonlLog?: JsonlLog;
  /**
   * Path to the `--mcp-config` JSON file forwarded to claude. Phase 6
   * generates this per session; Phase 5.8 accepts an operator-supplied
   * placeholder so the spawn surface is wired end to end.
   */
  mcpConfigPath?: string;
  /**
   * Per-session context factory. When provided, every spawn gets its
   * own grove-ask bridge + `--mcp-config` tmpfile, both keyed to the
   * session id. The bridge surfaces `event: question` on SSE; the
   * mcp-config path is forwarded to claude's argv so the spawned
   * grove-ask MCP child connects to the right socket. Cleanup runs
   * on session end.
   *
   * Tests inject a stub factory; production wires
   * `createAskBridge` + `writeMcpConfig` (see server/index.ts).
   */
  sessionContextFactory?: SessionContextFactory;
}

/** Everything the router needs to plumb a single chat session's MCP
 *  surface end-to-end. */
export interface SessionContext {
  bridge: AskBridge;
  /** Absolute path to the per-session `--mcp-config` JSON. */
  mcpConfigPath: string;
  /** Idempotent. Closes the bridge and unlinks the mcp-config tmpfile. */
  cleanup(): Promise<void>;
}

/** Per-session context factory. The router owns the returned context:
 *  it subscribes to questions, forwards answers, threads
 *  `mcpConfigPath` into the spawn argv, and runs `cleanup()` on
 *  session end. */
export type SessionContextFactory = (
  sessionId: string,
) => Promise<SessionContext>;

/* ── require-chat ───────────────────────────────────────────────── */

/**
 * Reject chat requests with **404** when `--allow-chat` is absent. 404
 * (not 403) so the response is indistinguishable from "no such route",
 * matching the SPA's own 404 for `/chat` when the capability is off.
 */
export function requireChat(allowChat: boolean) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    if (!allowChat) {
      res.status(404).json({ error: 'not-found' });
      return;
    }
    next();
  };
}

/* ── JSON parser-error mapping ──────────────────────────────────── */

function jsonOnly(req: Request, res: Response, next: NextFunction): void {
  const ct = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
  if (ct !== 'application/json') {
    res.status(415).json({ error: 'unsupported-media-type' });
    return;
  }
  next();
}

function jsonErrorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  if (err && typeof err === 'object') {
    const e = err as { type?: string };
    if (e.type === 'entity.too.large') {
      res.status(413).json({ error: 'too-large' });
      return;
    }
    if (e.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'bad-json' });
      return;
    }
  }
  next(err);
}

/* ── SSE wire ──────────────────────────────────────────────────── */

interface SseEvent {
  /** SSE event name; absent → defaults to "message". */
  event?: string;
  data: unknown;
  /** Monotonic id used to populate the SSE `id:` line when present. */
  seq?: number;
}

function openSse(res: Response): void {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function writeSseEvent(res: Response, ev: SseEvent): void {
  /* `id:` first per SSE convention; the browser's EventSource records
   * it as `lastEventId` regardless of whether the event was named or
   * default-`message`. Resume on reconnect uses this. */
  if (ev.seq !== undefined) res.write(`id: ${ev.seq}\n`);
  if (ev.event) res.write(`event: ${ev.event}\n`);
  res.write(`data: ${JSON.stringify(ev.data)}\n\n`);
}

/**
 * Parse the SSE `Last-Event-ID` header into a numeric checkpoint.
 * Returns `null` when absent, malformed, or non-numeric — caller
 * should treat that as "no checkpoint" and replay everything.
 */
function parseLastEventId(headerValue: unknown): number | null {
  if (typeof headerValue !== 'string') return null;
  if (headerValue.length === 0) return null;
  const n = Number(headerValue);
  return Number.isFinite(n) ? n : null;
}

/* ── Mock JSONL fixture ─────────────────────────────────────────── */

const FIXTURE_PATH = (() => {
  const here = dirname(fileURLToPath(import.meta.url));
  return join(here, '__fixtures__', 'recorded-run.jsonl');
})();

let fixtureCache: SseEvent[] | null = null;

async function loadFixtureFrames(): Promise<SseEvent[]> {
  if (fixtureCache) return fixtureCache;
  const text = await readFile(FIXTURE_PATH, 'utf8');
  const frames: SseEvent[] = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((l) => ({ data: JSON.parse(l) as unknown }));
  fixtureCache = frames;
  return frames;
}

/* ── Mock session map (used when sessionManager is absent) ────── */

interface MockSessionState {
  meta: ChatSession;
  history: SseEvent[];
  emitter: EventEmitter;
  aborted: boolean;
  done: boolean;
}

/* ── Router ─────────────────────────────────────────────────────── */

export function chatRouter(options: ChatRouterOptions): Router {
  const router = Router();
  const allowChat = options.allowChat === true;

  /* Apply the require-chat gate to every chat route. Mounted first so
   * even unknown sub-paths under `/api/chat/*` 404 when chat is off. */
  router.use(requireChat(allowChat));

  /* ── GET /api/chat/cwds ──────────────────────────────────────────
   * Mounted BEFORE csrfOrigin because Angular HttpClient's
   * XMLHttpRequest does not attach an `Origin` header to same-origin
   * GETs (the SPA hits this endpoint on every drawer-open) and an
   * Origin/Host comparison is moot for unauthenticated reads of
   * server-side configuration anyway: same-origin policy blocks any
   * cross-origin attacker from reading the response, so the check
   * only ever rejected the legitimate SPA. The response is just the
   * configured `--chat-root` paths — no project file content, no
   * session output. */
  router.get('/cwds', (_req, res) => {
    const cwds = options.cwdAllowlist?.roots ?? [];
    res.json({ cwds, default: options.defaultCwd ?? cwds[0] ?? '' });
  });

  /* Origin === Host on every state-changing route. We apply it at the
   * router level for read routes too — sessions, streams and logs
   * expose project file content the requester just asked claude to
   * read, so we keep the belt-and-braces gate there. /cwds above is
   * exempt — see its block comment. */
  router.use(csrfOrigin);

  if (options.sessionManager && options.jsonlLog) {
    installRealHandlers(router, {
      ...options,
      sessionManager: options.sessionManager,
      jsonlLog: options.jsonlLog,
    });
  } else {
    installMockHandlers(router, options);
  }

  return router;
}

/* ── Real handlers (sessionManager + jsonlLog) ─────────────────── */

interface RealOptions extends ChatRouterOptions {
  sessionManager: SessionManager;
  jsonlLog: JsonlLog;
}

function installRealHandlers(router: Router, options: RealOptions): void {
  const { sessionManager, jsonlLog } = options;
  /* One bridge per running session. Populated when the optional
   * factory is set; `POST /answer` reads from this map, and the
   * `end` listener attached at spawn time deletes + closes both the
   * bridge and the per-session mcp-config tmpfile via `ctx.cleanup`. */
  const bridges = new Map<string, AskBridge>();

  router.post(
    '/sessions',
    jsonOnly,
    express.json({ limit: '256kb' }),
    jsonErrorHandler,
    async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (typeof body !== 'object' || body === null) {
        res.status(400).json({ error: 'bad-body' });
        return;
      }
      const role = typeof body['role'] === 'string' ? body['role'] : 'plan';
      const mode = parseMode(body['mode']);
      if (mode === null) {
        /* Spec §"Backend" line 367 + §Security line 1867: "mode is one
         * of the four known values." Reject explicitly rather than
         * coerce to plan so a typo'd client gets a clear 400 instead
         * of an unexpected permission mode. */
        res.status(400).json({ error: 'bad-mode' });
        return;
      }
      const cwd = typeof body['cwd'] === 'string' ? body['cwd'] : options.defaultCwd ?? '';
      const allowedTools = parseStringArray(body['allowedTools']);
      /* Spec §:408: "allowedTools is a non-empty array of strings."
       * Every role needs at least `mcp__grove-ask__ask_user` so an
       * empty list is misuse — reject before spawning so the user
       * gets a clear 400 instead of a degenerate run. */
      if (allowedTools.length === 0) {
        res.status(400).json({ error: 'allowed-tools-empty' });
        return;
      }
      /* disallowedTools is optional but, when present, must be an
       * array of strings — silent coerce-to-empty hides client bugs. */
      if (
        body['disallowedTools'] !== undefined &&
        !isStringArray(body['disallowedTools'])
      ) {
        res.status(400).json({ error: 'bad-disallowed-tools' });
        return;
      }
      const disallowedTools = parseStringArray(body['disallowedTools']);
      const systemPromptAddendum =
        typeof body['systemPromptAddendum'] === 'string'
          ? body['systemPromptAddendum']
          : undefined;
      /* Spec §"HTTP surface" line 366 + §Security line 1869: the wire
       * field is `prompt` (a string), already assembled by the client.
       * Reject when missing or oversized — 256 KB is the hard cap that
       * also bounds the express.json() limit one layer up, but checking
       * here gives a clean 'prompt-too-large' over the generic 413. */
      if (typeof body['prompt'] !== 'string') {
        res.status(400).json({ error: 'prompt-required' });
        return;
      }
      const prompt = body['prompt'];
      if (Buffer.byteLength(prompt, 'utf8') > 256 * 1024) {
        res.status(400).json({ error: 'prompt-too-large' });
        return;
      }

      let realCwd = cwd;
      if (options.cwdAllowlist && cwd) {
        try {
          realCwd = await options.cwdAllowlist.ensureAllowed(cwd);
        } catch {
          res.status(403).json({ error: 'cwd-not-allowed' });
          return;
        }
      }

      /* claude-runner unconditionally appends `AskUserQuestion` to
       * --disallowedTools regardless of what `disallowedTools`
       * contains, so a hostile or careless body cannot re-enable the
       * built-in tool that bypasses our question modal. */

      /* Reserve an id first so the per-session ask-bridge socket and
       * mcp-config tmpfile can be keyed to the canonical id BEFORE
       * spawn (claude needs the mcp-config path baked into argv).
       * The reservation itself enforces the concurrency cap so
       * concurrent /sessions requests can't hold N reservations
       * before any of them reaches spawn(). */
      let sid: string;
      try {
        sid = sessionManager.reserveId();
      } catch (err) {
        if (err instanceof TooManyConcurrentError) {
          res.status(429).json({ error: 'too-many-concurrent' });
          return;
        }
        throw err;
      }
      let context: SessionContext | undefined;
      try {
        if (options.sessionContextFactory) {
          context = await options.sessionContextFactory(sid);
        }
      } catch {
        sessionManager.releaseId(sid);
        res.status(500).json({ error: 'context-init-failed' });
        return;
      }

      const spawnReq: SpawnRequest = {
        prompt,
        mode,
        allowedTools,
        disallowedTools,
        ...(systemPromptAddendum ? { systemPromptAddendum } : {}),
        cwd: realCwd,
        mcpConfigPath:
          context?.mcpConfigPath ?? options.mcpConfigPath ?? '',
        role,
      };

      let session: ManagedSession;
      try {
        session = sessionManager.spawn(spawnReq, { id: sid });
      } catch (err) {
        if (context) await context.cleanup().catch(() => undefined);
        sessionManager.releaseId(sid);
        if (err instanceof TooManyConcurrentError) {
          res.status(429).json({ error: 'too-many-concurrent' });
          return;
        }
        throw err;
      }

      /* Persist initial meta + every emitted frame. Errors are
       * swallowed: a write failure must not crash the live session,
       * just lose durability for that frame. */
      jsonlLog.writeMeta(session.meta).catch(() => undefined);
      session.emitter.on('frame', (frame: SessionFrame) => {
        jsonlLog.append(session.id, frame).catch(() => undefined);
      });
      session.emitter.on('end', () => {
        jsonlLog.writeMeta(session.meta).catch(() => undefined);
      });

      /* Wire the per-session bridge: forward question frames onto the
       * SSE wire (via `injectFrame` so they land in history and
       * survive reconnect) and tear down on session end. */
      if (context) {
        const { bridge, cleanup } = context;
        bridges.set(sid, bridge);
        bridge.onQuestion((qid, payload) => {
          /* Wire field is `id` per design §"HTTP surface" / §"Wire flow
           * end-to-end"; the bridge's local parameter name happens to
           * be `qid` (q-id) but only the HTTP boundary names matter. */
          sessionManager.injectFrame(sid, {
            event: 'question',
            data: { id: qid, payload },
          });
        });
        session.emitter.on('end', () => {
          bridges.delete(sid);
          cleanup().catch(() => undefined);
        });
      }

      /* Spec §"Logs are durable" line 393 lists `spawned` alongside
       * `aborted/timeout/done/error` as one of the synthetic
       * lifecycle frames the JSONL replay needs. Without this the
       * client reducer can't distinguish "session entered the
       * `running` state" from "session was already running when we
       * connected" on a /log replay. Emitted after listeners are
       * wired so it lands in both history and the JSONL log. */
      sessionManager.injectFrame(sid, {
        event: 'status',
        data: { state: 'spawned' },
      });

      res.status(201).json({ sessionId: session.id });
    },
  );

  router.get('/sessions', async (_req, res) => {
    /* In-memory wins on collision with disk: a running session has
     * fresher meta than the boot-merged sidecar. */
    const live = new Map(sessionManager.list().map((s) => [s.id, toSummary(s.meta)]));
    const disk = await jsonlLog.loadAllMeta();
    for (const meta of disk) {
      if (!live.has(meta.id)) live.set(meta.id, toSummary(meta));
    }
    const list = Array.from(live.values()).sort((a, b) =>
      b.header.startedAt.localeCompare(a.header.startedAt),
    );
    res.json(list);
  });

  router.get('/sessions/:id/stream', (req, res) => {
    const id = String(req.params['id'] ?? '');
    const session = sessionManager.get(id);
    if (!session) {
      res.status(404).json({ error: 'not-found' });
      return;
    }

    openSse(res);

    /* Last-Event-ID resume per spec §"HTTP surface" / line 367. The
     * client's checkpoint is the highest seq it received before the
     * disconnect; we replay only frames whose seq is strictly greater.
     * A missing/invalid header replays the whole history (the original
     * behavior, preserved when the client opens a fresh stream).
     *
     * Browsers don't expose a way to set the `Last-Event-ID` header
     * on EventSource for a deliberate reopen — only the auto-reconnect
     * path sends it. The `?lastEventId=N` query mirror lets the SPA
     * resume across an Observable resubscribe (route change,
     * navigate-away-and-back). Header wins when both are present. */
    const headerSince = parseLastEventId(req.headers['last-event-id']);
    const querySince = parseLastEventId(req.query['lastEventId']);
    const since = headerSince ?? querySince;
    for (const frame of session.history) {
      if (
        since !== null &&
        frame.seq !== undefined &&
        frame.seq <= since
      ) continue;
      writeSseEvent(res, frame);
    }

    if (session.meta.status === 'done' || session.meta.status === 'aborted' ||
        session.meta.status === 'error' || session.meta.status === 'timeout') {
      res.end();
      return;
    }

    const onFrame = (frame: SessionFrame): void => writeSseEvent(res, frame);
    const onEnd = (): void => {
      res.end();
    };
    session.emitter.on('frame', onFrame);
    session.emitter.on('end', onEnd);
    req.on('close', () => {
      session.emitter.off('frame', onFrame);
      session.emitter.off('end', onEnd);
    });
  });

  router.get('/sessions/:id/log', async (req, res) => {
    const id = String(req.params['id'] ?? '');
    const meta = (await jsonlLog.loadMeta(id)) ??
      (sessionManager.get(id)?.meta ?? null);
    if (!meta) {
      res.status(404).json({ error: 'not-found' });
      return;
    }
    const frames = await jsonlLog.readLog(id);
    openSse(res);
    for (const frame of frames) writeSseEvent(res, frame as SseEvent);
    res.end();
  });

  router.post(
    '/sessions/:id/answer',
    jsonOnly,
    express.json({ limit: '100kb' }),
    jsonErrorHandler,
    (req: Request, res: Response) => {
      const id = String(req.params['id'] ?? '');
      const session = sessionManager.get(id);
      if (!session) {
        res.status(404).json({ error: 'not-found' });
        return;
      }
      /* Spec §"HTTP surface" / §"Wire flow end-to-end":
       *   body: { questionId: string, answer: AskUserOutput }
       *   AskUserOutput = { answers: Record<string,string|string[]>, cancelled?: boolean } */
      const body = (req.body ?? {}) as {
        questionId?: unknown;
        answer?: unknown;
      };
      if (typeof body.questionId !== 'string') {
        res.status(400).json({ error: 'bad-body' });
        return;
      }
      const answer = body.answer as
        | { answers?: unknown; cancelled?: unknown }
        | undefined;
      if (
        !answer ||
        typeof answer !== 'object' ||
        typeof answer.answers !== 'object' ||
        answer.answers === null
      ) {
        res.status(400).json({ error: 'bad-body' });
        return;
      }
      const bridge = bridges.get(id);
      if (!bridge) {
        /* Bridge was never created (factory absent) or was torn down
         * after the session ended. Either way, the answer cannot be
         * delivered — but the session does exist, so 503 distinguishes
         * "no bridge" from "wrong session id" (404). */
        res.status(503).json({ error: 'bridge-unavailable' });
        return;
      }
      const askUserOutput: { answers: unknown; cancelled?: true } = {
        answers: answer.answers,
      };
      if (answer.cancelled === true) askUserOutput.cancelled = true;
      const delivered = bridge.answer(body.questionId, askUserOutput);
      if (!delivered) {
        /* Bridge alive but no MCP child registered — likely the child
         * died or never connected. Caller can retry; in practice the
         * session itself should be aborted. */
        res.status(409).json({ error: 'no-child-connected' });
        return;
      }
      /* Spec §"Streaming and the on-the-wire event model" line
       * 1376-1380: the JSONL log carries an `answer` frame so a
       * replay reducer can resolve the matching question event
       * inline. The live SSE clients also see it (a no-op for the
       * answering tab — its modal already closed) but consistent
       * wire shape is cheaper than gating per-listener. */
      sessionManager.injectFrame(id, {
        event: 'answer',
        data: { id: body.questionId, answer: askUserOutput },
      });
      res.status(204).end();
    },
  );

  router.post('/sessions/:id/abort', async (req, res) => {
    const id = String(req.params['id'] ?? '');
    const session = sessionManager.get(id);
    if (!session) {
      res.status(404).json({ error: 'not-found' });
      return;
    }
    /* Spec §"Wire flow end-to-end" edge case 3: if a question is in
     * flight when abort hits, resolve it with `{cancelled: true}`
     * first so the agent's `ask_user` tool call returns cleanly
     * rather than hanging until SIGTERM kills the child. The bridge
     * write is synchronous on the unix socket, so the answer frame
     * is on the wire before the SIGINT signal is delivered. */
    const bridge = bridges.get(id);
    if (bridge?.isConnected()) {
      for (const qid of bridge.pendingQuestionIds()) {
        bridge.answer(qid, { answers: {}, cancelled: true });
      }
    }
    /* Don't await — the abort chain can take up to sigkillAfterMs and
     * the caller doesn't need to block. The status frame is emitted
     * over the live SSE stream by the manager. */
    sessionManager.abort(id).catch(() => undefined);
    res.status(204).end();
  });
}

function toSummary(meta: ChatSession): { id: string; header: RunHeader } {
  return {
    id: meta.id,
    header: {
      role: meta.role,
      mode: meta.mode,
      cwd: meta.cwd,
      status: meta.status,
      startedAt: meta.startedAt,
      ...(meta.endedAt !== undefined ? { endedAt: meta.endedAt } : {}),
      ...(meta.durationMs !== undefined ? { durationMs: meta.durationMs } : {}),
      ...(meta.costUsd !== undefined ? { costUsd: meta.costUsd } : {}),
      ...(meta.tokensIn !== undefined ? { tokensIn: meta.tokensIn } : {}),
      ...(meta.tokensOut !== undefined ? { tokensOut: meta.tokensOut } : {}),
    },
  };
}

/**
 * Parse a body field into a PermissionMode. Returns null on
 * anything that isn't one of the four known modes — spec §Security
 * line 1867 says clients must send one of the four; the handler
 * 400s on null rather than coercing.
 *
 * Undefined-or-missing maps to the safe default `'plan'` so older
 * clients that omit the field still work.
 */
function parseMode(value: unknown): PermissionMode | null {
  if (value === undefined || value === null) return 'plan';
  if (
    value === 'default' ||
    value === 'acceptEdits' ||
    value === 'plan' ||
    value === 'bypassPermissions'
  ) {
    return value;
  }
  return null;
}

function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((v): v is string => typeof v === 'string')
  );
}

function parseStringArray(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string');
}

/* ── Mock handlers ──────────────────────────────────────────────── */

function installMockHandlers(router: Router, options: ChatRouterOptions): void {
  const tickMs = Math.max(0, options.streamTickMs ?? 50);
  const sessions = new Map<string, MockSessionState>();

  router.post(
    '/sessions',
    jsonOnly,
    express.json({ limit: '256kb' }),
    jsonErrorHandler,
    async (req: Request, res: Response) => {
      const body = (req.body ?? {}) as {
        cwd?: unknown;
        role?: unknown;
        mode?: unknown;
      };
      if (typeof body !== 'object' || body === null) {
        res.status(400).json({ error: 'bad-body' });
        return;
      }
      const cwd = typeof body.cwd === 'string' ? body.cwd : options.defaultCwd ?? '';
      const role = typeof body.role === 'string' ? body.role : 'plan';

      if (options.cwdAllowlist && cwd) {
        try {
          await options.cwdAllowlist.ensureAllowed(cwd);
        } catch {
          res.status(403).json({ error: 'cwd-not-allowed' });
          return;
        }
      }

      const sessionId = nextMockId(sessions);
      const meta: ChatSession = {
        id: sessionId,
        cwd,
        role,
        mode: 'plan',
        status: 'spawned',
        startedAt: new Date().toISOString(),
      };
      sessions.set(sessionId, {
        meta,
        history: [],
        emitter: new EventEmitter(),
        aborted: false,
        done: false,
      });
      res.status(201).json({ sessionId });
    },
  );

  router.get('/sessions', (_req, res) => {
    const list = Array.from(sessions.values()).map((s) => ({
      id: s.meta.id,
      header: {
        role: s.meta.role,
        mode: s.meta.mode,
        cwd: s.meta.cwd,
        status: s.meta.status,
        startedAt: s.meta.startedAt,
        endedAt: s.meta.endedAt,
        durationMs: s.meta.durationMs,
        costUsd: s.meta.costUsd,
        tokensIn: s.meta.tokensIn,
        tokensOut: s.meta.tokensOut,
      },
    }));
    res.json(list);
  });

  router.get('/sessions/:id/stream', async (req, res) => {
    const id = String(req.params['id'] ?? '');
    const session = sessions.get(id);
    if (!session) {
      res.status(404).json({ error: 'not-found' });
      return;
    }

    openSse(res);
    for (const ev of session.history) writeSseEvent(res, ev);

    const onFrame = (ev: SseEvent): void => writeSseEvent(res, ev);
    const onEnd = (): void => {
      res.end();
    };
    session.emitter.on('frame', onFrame);
    session.emitter.on('end', onEnd);

    req.on('close', () => {
      session.emitter.off('frame', onFrame);
      session.emitter.off('end', onEnd);
    });

    if (!session.done && session.history.length === 0) {
      runMockStream(session, tickMs).catch(() => undefined);
    }
  });

  router.get('/sessions/:id/log', async (req, res) => {
    const id = String(req.params['id'] ?? '');
    const session = sessions.get(id);
    if (!session) {
      res.status(404).json({ error: 'not-found' });
      return;
    }
    openSse(res);
    for (const ev of session.history) writeSseEvent(res, ev);
    res.end();
  });

  router.post(
    '/sessions/:id/answer',
    jsonOnly,
    express.json({ limit: '100kb' }),
    jsonErrorHandler,
    (req: Request, res: Response) => {
      const id = String(req.params['id'] ?? '');
      const session = sessions.get(id);
      if (!session) {
        res.status(404).json({ error: 'not-found' });
        return;
      }
      const body = (req.body ?? {}) as {
        questionId?: unknown;
        answer?: unknown;
      };
      const answer = body.answer as
        | { answers?: unknown }
        | undefined;
      if (
        typeof body.questionId !== 'string' ||
        !answer ||
        typeof answer !== 'object' ||
        typeof answer.answers !== 'object' ||
        answer.answers === null
      ) {
        res.status(400).json({ error: 'bad-body' });
        return;
      }
      res.status(204).end();
    },
  );

  router.post('/sessions/:id/abort', (req, res) => {
    const id = String(req.params['id'] ?? '');
    const session = sessions.get(id);
    if (!session) {
      res.status(404).json({ error: 'not-found' });
      return;
    }
    if (!session.aborted) {
      session.aborted = true;
      session.meta.status = 'aborted';
      const frame: SseEvent = {
        event: 'status',
        data: { state: 'aborted' },
      };
      session.history.push(frame);
      session.emitter.emit('frame', frame);
      session.emitter.emit('end');
      session.done = true;
    }
    res.status(204).end();
  });
}

async function runMockStream(
  session: MockSessionState,
  tickMs: number,
): Promise<void> {
  const frames = await loadFixtureFrames();
  for (const ev of frames) {
    if (session.aborted || session.done) return;
    session.history.push(ev);
    session.emitter.emit('frame', ev);
    if (tickMs > 0) await delay(tickMs);
  }
  session.meta.status = 'done';
  session.done = true;
  session.emitter.emit('end');
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nextMockId(sessions: Map<string, MockSessionState>): string {
  let n = sessions.size + 1;
  while (sessions.has(`mock-${n}`)) n++;
  return `mock-${n}`;
}

/* Re-export so module consumers don't need to import jsonl-log just
 * for the LogFrame type when calling readLog directly. */
export type { LogFrame };
