#!/usr/bin/env node
/**
 * grove-ask MCP server bin entry. Spawned by the `claude` CLI through
 * `--mcp-config`. Speaks MCP over stdio (JSON-RPC 2.0,
 * newline-delimited JSON, one message per line). Exposes a single
 * tool `ask_user` whose schema mirrors AskUserQuestion. On tool call,
 * forwards a `question` frame on the per-session unix socket and
 * resolves the call once the matching `answer` arrives.
 *
 * The Express side (ask-bridge) creates the socket, sets mode 0600,
 * and passes `GROVE_CHAT_SOCKET` + `GROVE_CHAT_SESSION_ID` via env on
 * the claude spawn. The MCP child connects, sends `register`, and
 * starts servicing tool calls.
 *
 * Every part of the I/O glue lives here so the protocol module stays
 * pure and unit-testable.
 */
import { connect, type Socket } from 'node:net';

import { wrapJsonlStream, type JsonlFramer, type Frame } from './socket.js';
import {
  makeRpcHandler,
  type AskInvoker,
  type JsonRpcRequest,
} from './protocol.js';

interface PendingResolver {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

function main(): void {
  const socketPath = process.env['GROVE_CHAT_SOCKET'];
  const sessionId = process.env['GROVE_CHAT_SESSION_ID'];
  if (!socketPath || !sessionId) {
    process.stderr.write(
      'grove-ask: missing GROVE_CHAT_SOCKET / GROVE_CHAT_SESSION_ID env\n',
    );
    process.exit(2);
  }

  const sock: Socket = connect(socketPath);
  sock.on('error', (err: Error) => {
    process.stderr.write(`grove-ask: socket error: ${err.message}\n`);
    process.exit(1);
  });

  sock.once('connect', () => {
    const bridge = wrapJsonlStream(sock);
    bridge.send({ kind: 'register', sessionId });

    const invoker = makeAskInvoker(bridge);
    const rpc = makeRpcHandler(invoker);

    /* Stdin: one JSON-RPC message per line. */
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk: string) => {
      buf += chunk;
      let idx: number;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (line.length === 0) continue;
        let req: JsonRpcRequest;
        try {
          req = JSON.parse(line);
        } catch {
          continue;
        }
        rpc(req)
          .then((response) => {
            if (response) process.stdout.write(JSON.stringify(response) + '\n');
          })
          .catch(() => undefined);
      }
    });

    process.stdin.on('end', () => process.exit(0));
    bridge.on('close', () => process.exit(0));
  });
}

/**
 * Bridges an MCP `tools/call` for `ask_user` into a `question` frame
 * on the unix socket. Enforces *one outstanding question per session*
 * — a second call before the first resolves is queued in arrival
 * order. The agent doesn't fan out questions in practice; the queue
 * is defence in depth so a buggy model can't deadlock.
 */
export function makeAskInvoker(bridge: JsonlFramer): AskInvoker {
  const pending = new Map<string, PendingResolver>();
  const queue: Array<() => void> = [];
  let activeId: string | null = null;
  let nextQid = 1;

  bridge.on('frame', (frame: Frame) => {
    if (frame['kind'] !== 'answer') return;
    if (typeof frame['id'] !== 'string') return;
    const handler = pending.get(frame['id']);
    if (!handler) return;
    pending.delete(frame['id']);
    handler.resolve(frame['result'] ?? { answers: {} });
    if (activeId === frame['id']) {
      activeId = null;
      const next = queue.shift();
      if (next) next();
    }
  });

  bridge.on('close', () => {
    /* Reject any in-flight calls so the agent gets a clean error
     * rather than hanging forever. */
    for (const handler of pending.values()) {
      handler.reject(new Error('grove-ask bridge closed'));
    }
    pending.clear();
  });

  return {
    invokeAskUser(args: unknown): Promise<unknown> {
      return new Promise((resolve, reject) => {
        const id = `q-${nextQid++}`;
        const dispatch = (): void => {
          activeId = id;
          pending.set(id, { resolve, reject });
          bridge.send({ kind: 'question', id, payload: args });
        };
        if (activeId === null) dispatch();
        else queue.push(dispatch);
      });
    },
  };
}

const isMain =
  import.meta.url.startsWith('file:') &&
  process.argv[1] !== undefined &&
  import.meta.url.includes(process.argv[1].replace(/\.[^.]+$/, ''));

if (isMain) main();
