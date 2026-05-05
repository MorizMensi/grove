/**
 * JSONL framer shared by both ends of the grove-ask bridge.
 *
 *   Express side  ←—— unix socket ——→  grove-ask MCP child (stdio of claude)
 *
 * Both ends speak the same wire: one JSON object per line, UTF-8.
 * Anything that doesn't `JSON.parse` is dropped (a defensive measure;
 * neither end emits malformed lines in practice).
 *
 * The framer is intentionally minimal — no length prefixing, no
 * back-pressure handling, no max-frame guard. The bridge frames are
 * tiny (registration handshake, one question, one answer per cycle)
 * and the socket has a short lifetime (one session). The 100 KB body
 * cap on `POST /answer` already bounds the largest answer payload.
 */
import { EventEmitter } from 'node:events';

export type Frame = Record<string, unknown>;

export interface JsonlFramer extends EventEmitter {
  /** Encode a frame as a JSON line and push it to the wire. */
  send(frame: Frame): boolean;
  /** Half-close the underlying writable. */
  end(): void;
}

/**
 * Wrap a duplex byte-stream so each `data` chunk is split on `\n`
 * into JSON frames, and each `send(frame)` writes one JSON line.
 *
 * The returned emitter fires:
 *   - `frame`  with a parsed `Frame` for each well-formed line
 *   - `close`  when the underlying stream closes
 *   - `error`  when the underlying stream errors
 */
export function wrapJsonlStream(
  rw: NodeJS.ReadableStream & NodeJS.WritableStream,
): JsonlFramer {
  const emitter = new EventEmitter() as JsonlFramer;
  let buf = '';

  rw.on('data', (chunk: Buffer | string) => {
    buf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
    let idx: number;
    while ((idx = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (line.length === 0) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        emitter.emit('frame', parsed as Frame);
      }
    }
  });

  rw.on('close', () => emitter.emit('close'));
  rw.on('error', (err: Error) => emitter.emit('error', err));

  emitter.send = (frame: Frame): boolean => {
    return rw.write(JSON.stringify(frame) + '\n');
  };

  emitter.end = (): void => {
    rw.end();
  };

  return emitter;
}
