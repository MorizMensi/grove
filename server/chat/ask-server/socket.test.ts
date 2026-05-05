/**
 * Tests for the JSONL framer. Uses a `Duplex` stream stub so we can
 * synthesize incoming bytes and observe outgoing writes without
 * actually opening a socket.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Duplex, PassThrough } from 'node:stream';

import { wrapJsonlStream, type Frame } from './socket.js';

/* A loopback duplex: bytes written by `send()` are observable via
 * `outgoing`, bytes pushed via `recv()` arrive on the readable side. */
class Loopback extends Duplex {
  outgoing: string[] = [];
  recv(text: string): void {
    this.push(Buffer.from(text, 'utf8'));
  }
  override _read(): void {
    /* push-driven; nothing to do here. */
  }
  override _write(
    chunk: Buffer,
    _enc: string,
    cb: (err?: Error | null) => void,
  ): void {
    this.outgoing.push(chunk.toString('utf8'));
    cb();
  }
}

/* `lp.recv()` pushes via the readable buffer; the 'data' event
 * fires asynchronously, so each recv-then-assert flow needs a
 * microtask gap. */
const tick = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

test('frames each newline-delimited JSON object', async () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  const frames: Frame[] = [];
  framer.on('frame', (f) => frames.push(f));
  lp.recv('{"a":1}\n{"a":2}\n');
  await tick();
  assert.deepEqual(frames, [{ a: 1 }, { a: 2 }]);
});

test('handles a frame split across two chunks', async () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  const frames: Frame[] = [];
  framer.on('frame', (f) => frames.push(f));
  lp.recv('{"hello":');
  lp.recv('"world"}\n');
  await tick();
  assert.deepEqual(frames, [{ hello: 'world' }]);
});

test('multiple frames arrive in a single chunk', async () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  const frames: Frame[] = [];
  framer.on('frame', (f) => frames.push(f));
  lp.recv('{"a":1}\n{"b":2}\n{"c":3}\n');
  await tick();
  assert.equal(frames.length, 3);
  assert.deepEqual(frames[2], { c: 3 });
});

test('drops malformed lines silently', async () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  const frames: Frame[] = [];
  framer.on('frame', (f) => frames.push(f));
  lp.recv('not-json\n{"ok":true}\n');
  await tick();
  assert.deepEqual(frames, [{ ok: true }]);
});

test('drops top-level non-object JSON (numbers, strings, arrays)', async () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  const frames: Frame[] = [];
  framer.on('frame', (f) => frames.push(f));
  lp.recv('42\n"hello"\n[1,2,3]\n{"ok":true}\n');
  await tick();
  assert.deepEqual(frames, [{ ok: true }]);
});

test('skips empty / whitespace-only lines', async () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  const frames: Frame[] = [];
  framer.on('frame', (f) => frames.push(f));
  lp.recv('\n   \n{"a":1}\n');
  await tick();
  assert.deepEqual(frames, [{ a: 1 }]);
});

test('send() writes a JSON line ending with \\n', () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  framer.send({ kind: 'hello', n: 1 });
  framer.send({ kind: 'world' });
  assert.equal(
    lp.outgoing.join(''),
    '{"kind":"hello","n":1}\n{"kind":"world"}\n',
  );
});

test('end() closes the underlying writable', async () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  let finished = false;
  lp.on('finish', () => {
    finished = true;
  });
  framer.end();
  await new Promise((r) => setImmediate(r));
  assert.equal(finished, true);
});

test('emits close when the underlying stream closes', async () => {
  const stream = new PassThrough();
  const framer = wrapJsonlStream(stream);
  let closed = false;
  framer.on('close', () => {
    closed = true;
  });
  stream.end();
  stream.destroy();
  await new Promise((r) => setImmediate(r));
  assert.equal(closed, true);
});

test('round-trips a question/answer pair', async () => {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  const frames: Frame[] = [];
  framer.on('frame', (f) => frames.push(f));
  framer.send({
    kind: 'question',
    id: 'q-1',
    payload: { questions: [] },
  });
  lp.recv('{"kind":"answer","id":"q-1","result":{"answers":{}}}\n');
  await tick();
  assert.equal(frames.length, 1);
  assert.equal((frames[0] as { kind: string }).kind, 'answer');
  assert.equal(
    lp.outgoing[0],
    '{"kind":"question","id":"q-1","payload":{"questions":[]}}\n',
  );
});
