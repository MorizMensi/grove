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
 * v1 (Phase 4) returns shape-correct mock responses. Phase 5 swaps the
 * handlers for real `claude` spawn + JSONL replay; the route shapes do
 * not change.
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

import { csrfOrigin } from './chat-csrf.js';
import type { CwdAllowlist } from './cwd-allowlist.js';
import type { ChatSession } from './session-types.js';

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
}

/* ── Frame types ────────────────────────────────────────────────── */

type RawFrame = { type: string; [key: string]: unknown };

interface SseEvent {
  /** SSE event name; absent → defaults to "message". */
  event?: string;
  data: unknown;
}

interface SessionState {
  meta: ChatSession;
  /** Replay buffer of frames already streamed (for late subscribers). */
  history: SseEvent[];
  emitter: EventEmitter;
  /** Set true on first abort so further reads append the status frame. */
  aborted: boolean;
  done: boolean;
}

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
    .map((l) => ({ data: JSON.parse(l) as RawFrame }));
  fixtureCache = frames;
  return frames;
}

/* ── SSE wire ──────────────────────────────────────────────────── */

function openSse(res: Response): void {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Connection', 'keep-alive');
  /* Disable proxy buffering when an Nginx/Caddy is in front. */
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
}

function writeSseEvent(res: Response, ev: SseEvent): void {
  if (ev.event) res.write(`event: ${ev.event}\n`);
  res.write(`data: ${JSON.stringify(ev.data)}\n\n`);
}

/* ── Router ─────────────────────────────────────────────────────── */

export function chatRouter(options: ChatRouterOptions): Router {
  const router = Router();
  const allowChat = options.allowChat === true;
  const tickMs = Math.max(0, options.streamTickMs ?? 50);
  const sessions = new Map<string, SessionState>();

  /* Apply the require-chat gate to every chat route. Mounted first so
   * even unknown sub-paths under `/api/chat/*` 404 when chat is off. */
  router.use(requireChat(allowChat));

  /* Origin === Host on every state-changing route. We apply it at the
   * router level for read routes too — there is no "safe" GET on the
   * chat surface; sessions, streams and logs all expose project file
   * content the requester just asked claude to read. */
  router.use(csrfOrigin);

  /* ── POST /api/chat/sessions ─────────────────────────────────── */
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

  /* ── GET /api/chat/sessions ──────────────────────────────────── */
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

  /* ── GET /api/chat/sessions/:id/stream ───────────────────────── */
  router.get('/sessions/:id/stream', async (req, res) => {
    const id = String(req.params['id'] ?? '');
    const session = sessions.get(id);
    if (!session) {
      res.status(404).json({ error: 'not-found' });
      return;
    }

    openSse(res);

    /* Replay history first so a late-attaching EventSource doesn't drop
     * the leading frames. */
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

    /* If this is a fresh session, start replaying the fixture. */
    if (!session.done && session.history.length === 0) {
      runMockStream(session, tickMs).catch(() => {
        /* swallow: client disconnect is not an error */
      });
    }
  });

  /* ── GET /api/chat/sessions/:id/log ──────────────────────────── */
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

  /* ── POST /api/chat/sessions/:id/answer ──────────────────────── */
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
      const body = (req.body ?? {}) as { qid?: unknown; answers?: unknown };
      if (typeof body.qid !== 'string' || typeof body.answers !== 'object') {
        res.status(400).json({ error: 'bad-body' });
        return;
      }
      /* Mock: just acknowledge. Phase 6 wires this to the grove-ask
       * MCP bridge which forwards the answer back to the live claude
       * process. */
      res.status(204).end();
    },
  );

  /* ── POST /api/chat/sessions/:id/abort ───────────────────────── */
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

  /* ── GET /api/chat/cwds ──────────────────────────────────────── */
  router.get('/cwds', (_req, res) => {
    const cwds = options.cwdAllowlist?.roots ?? [];
    res.json({ cwds, default: options.defaultCwd ?? cwds[0] ?? '' });
  });

  return router;
}

/* ── Mock streaming engine ──────────────────────────────────────── */

async function runMockStream(
  session: SessionState,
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

function nextMockId(sessions: Map<string, SessionState>): string {
  let n = sessions.size + 1;
  while (sessions.has(`mock-${n}`)) n++;
  return `mock-${n}`;
}
