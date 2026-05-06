/**
 * Express side of the grove-ask socket bridge.
 *
 * Each chat session gets its own unix socket at
 * `<tmpdir>/grove-ask-<sid>.sock` (mode 0600, parent dir mode 0700)
 * for as long as the session is alive. The grove-ask MCP child the
 * `claude` CLI spawns connects to that socket, sends a `register`
 * frame to confirm its sessionId, and from then on JSONL-bridges
 * question/answer frames between the in-process bridge and the MCP
 * tool plumbing.
 *
 *   ┌─────────────┐  ──question──▶  ┌────────────────┐  ──MCP──▶
 *   │   Express   │  ◀──answer───   │   ask-bridge   │  ◀──MCP──
 *   │  /api/chat  │                 │  unix socket   │   tools/call
 *   └─────────────┘                 └────────────────┘
 *
 * Express subscribes via `onQuestion` and emits each question as a
 * synthetic SSE `event: question` frame; `POST /answer` calls
 * `answer(qid, payload)` and the bridge forwards an `answer` frame
 * back to the child, which resolves the model's tool call.
 *
 * The bridge accepts at most one connected child at a time. A second
 * connection that arrives while another is active wins (last-write
 * wins semantics) so a fresh claude spawn always overrides a stale
 * one — useful if a previous run was force-killed before its MCP
 * child noticed the parent socket closed.
 */
import { EventEmitter } from 'node:events';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  wrapJsonlStream,
  type Frame,
  type JsonlFramer,
} from './ask-server/socket.js';

export type QuestionHandler = (qid: string, payload: unknown) => void;

export interface AskBridge {
  /** Absolute path; pass via GROVE_CHAT_SOCKET on the claude spawn. */
  readonly socketPath: string;
  /**
   * Resolves with the registered sessionId on the first valid
   * `register` frame. Useful as a readiness gate for tests; in
   * production the SSE stream is open before the child registers
   * so the question channel is reactive anyway.
   */
  readonly registered: Promise<string>;
  /** Subscribe to question frames. Returns an unsubscribe function. */
  onQuestion(handler: QuestionHandler): () => void;
  /**
   * Forward an answer frame to the connected child. Returns false if
   * no child is currently connected — caller decides whether to drop
   * (mid-restart) or 404 (no in-flight question).
   */
  answer(qid: string, result: unknown): boolean;
  /** Whether a child is currently registered + connected. */
  readonly isConnected: () => boolean;
  /**
   * Snapshot of question ids the bridge has emitted but hasn't seen
   * a matching answer for yet. Used by `/abort` to resolve any
   * pending `ask_user` tool call with `{cancelled: true}` before
   * triggering the SIGINT chain (spec §"Wire flow end-to-end" edge
   * case 3).
   */
  pendingQuestionIds(): readonly string[];
  /** Tear down: close the server, unlink the socket, drop the dir. */
  close(): Promise<void>;
}

export interface CreateAskBridgeOptions {
  sessionId: string;
  /**
   * Override the parent dir for the socket. Defaults to a fresh
   * tmpdir-prefixed mkdtemp with mode 0700. When provided, the
   * caller owns the dir's lifecycle.
   */
  tmpDir?: string;
}

export async function createAskBridge(
  opts: CreateAskBridgeOptions,
): Promise<AskBridge> {
  const ownsDir = opts.tmpDir === undefined;
  const dir = opts.tmpDir ?? (await mkdtemp(join(tmpdir(), 'grove-chat-')));
  if (ownsDir) {
    await chmod(dir, 0o700).catch(() => undefined);
  }
  const socketPath = join(dir, `grove-ask-${opts.sessionId}.sock`);

  const events = new EventEmitter();
  let activeFramer: JsonlFramer | null = null;
  let registered = false;
  let resolveRegistered!: (sid: string) => void;
  const registeredPromise = new Promise<string>((resolve) => {
    resolveRegistered = resolve;
  });
  /* In-flight question ids — added on each `question` frame the
   * MCP child sends, removed when `answer()` forwards a matching
   * answer frame (or when the bridge is told to cancel them). */
  const pending = new Set<string>();

  const server: Server = createServer((conn: Socket) => {
    const framer = wrapJsonlStream(conn);

    framer.on('frame', (frame: Frame) => {
      const kind = frame['kind'];
      if (kind === 'register') {
        if (frame['sessionId'] !== opts.sessionId) {
          /* Wrong session; refuse the connection. */
          conn.destroy();
          return;
        }
        /* Promote this connection to active. The previous holder, if
         * any, gets its underlying socket dropped so the MCP child
         * exits cleanly rather than silently leaking. */
        if (activeFramer && activeFramer !== framer) {
          activeFramer.end();
        }
        activeFramer = framer;
        if (!registered) {
          registered = true;
          resolveRegistered(opts.sessionId);
        }
        events.emit('register', opts.sessionId);
        return;
      }
      if (kind === 'question' && typeof frame['id'] === 'string') {
        const qid = frame['id'];
        pending.add(qid);
        events.emit('question', qid, frame['payload']);
        return;
      }
    });

    framer.on('close', () => {
      if (activeFramer === framer) activeFramer = null;
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error): void => reject(err);
    server.once('error', onError);
    server.listen(socketPath, () => {
      server.off('error', onError);
      resolve();
    });
  });
  await chmod(socketPath, 0o600);

  let closed = false;
  return {
    socketPath,
    registered: registeredPromise,
    onQuestion(handler: QuestionHandler) {
      events.on('question', handler);
      return () => events.off('question', handler);
    },
    answer(qid: string, result: unknown): boolean {
      if (!activeFramer) return false;
      const sent = activeFramer.send({ kind: 'answer', id: qid, result });
      if (sent) pending.delete(qid);
      return sent;
    },
    isConnected: () => activeFramer !== null,
    pendingQuestionIds: () => Array.from(pending),
    async close(): Promise<void> {
      if (closed) return;
      closed = true;
      try {
        activeFramer?.end();
      } catch {
        /* swallow — child already gone */
      }
      activeFramer = null;
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      await rm(socketPath, { force: true });
      if (ownsDir) await rm(dir, { recursive: true, force: true });
    },
  };
}
