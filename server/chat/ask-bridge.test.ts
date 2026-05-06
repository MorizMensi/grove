/**
 * Tests for the Express-side ask-bridge. Drives the bridge with a
 * real net.connect against the unix socket so the tests exercise
 * the same wire the production grove-ask MCP child uses.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { stat } from 'node:fs/promises';

import { createAskBridge } from './ask-bridge.js';
import { wrapJsonlStream, type Frame, type JsonlFramer } from './ask-server/socket.js';

interface ChildEnd {
  framer: JsonlFramer;
  close: () => void;
  frames: Frame[];
}

async function connectChild(socketPath: string): Promise<ChildEnd> {
  const sock = connect(socketPath);
  await new Promise<void>((resolve, reject) => {
    sock.once('connect', resolve);
    sock.once('error', reject);
  });
  const framer = wrapJsonlStream(sock);
  const frames: Frame[] = [];
  framer.on('frame', (f) => frames.push(f));
  return {
    framer,
    frames,
    close: () => sock.destroy(),
  };
}

const tick = (ms = 0): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/* ── socket lifecycle ─────────────────────────────────────────── */

test('createAskBridge listens on a unix socket with mode 0600', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const stats = await stat(bridge.socketPath);
    /* Socket files: stats.mode & 0o777 should be 0o600. */
    assert.equal(stats.mode & 0o777, 0o600);
  } finally {
    await bridge.close();
  }
});

test('close unlinks the socket', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  const path = bridge.socketPath;
  await bridge.close();
  await assert.rejects(stat(path), /ENOENT/);
});

test('close is idempotent', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  await bridge.close();
  await bridge.close();
});

/* ── register handshake ───────────────────────────────────────── */

test('child can register and the registered promise resolves', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const child = await connectChild(bridge.socketPath);
    child.framer.send({ kind: 'register', sessionId: 's-1' });
    const sid = await bridge.registered;
    assert.equal(sid, 's-1');
    assert.equal(bridge.isConnected(), true);
    child.close();
  } finally {
    await bridge.close();
  }
});

test('mismatched sessionId is rejected', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const child = await connectChild(bridge.socketPath);
    child.framer.send({ kind: 'register', sessionId: 's-DOES-NOT-MATCH' });
    /* Bridge destroys the connection on mismatch. */
    await tick(20);
    assert.equal(bridge.isConnected(), false);
  } finally {
    await bridge.close();
  }
});

/* ── question / answer round-trip ─────────────────────────────── */

test('question frames surface via onQuestion', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const child = await connectChild(bridge.socketPath);
    child.framer.send({ kind: 'register', sessionId: 's-1' });
    await bridge.registered;

    const observed: { qid: string; payload: unknown }[] = [];
    bridge.onQuestion((qid, payload) => observed.push({ qid, payload }));
    child.framer.send({
      kind: 'question',
      id: 'q-1',
      payload: { questions: [{ question: 'hi?' }] },
    });
    await tick(20);
    assert.equal(observed.length, 1);
    assert.equal(observed[0].qid, 'q-1');
    child.close();
  } finally {
    await bridge.close();
  }
});

test('answer frames travel back to the child', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const child = await connectChild(bridge.socketPath);
    child.framer.send({ kind: 'register', sessionId: 's-1' });
    await bridge.registered;

    const sent = bridge.answer('q-1', { answers: { 'hi?': 'yo' } });
    assert.equal(sent, true);
    await tick(20);
    /* The child saw the answer frame. */
    const answer = child.frames.find((f) => f['kind'] === 'answer');
    assert.ok(answer);
    assert.equal(answer!['id'], 'q-1');
    assert.deepEqual(answer!['result'], { answers: { 'hi?': 'yo' } });
    child.close();
  } finally {
    await bridge.close();
  }
});

test('answer returns false when no child is connected', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const sent = bridge.answer('q-1', { answers: {} });
    assert.equal(sent, false);
  } finally {
    await bridge.close();
  }
});

/* ── pending question tracking ────────────────────────────────── */

test('pendingQuestionIds reports unanswered question frames', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const child = await connectChild(bridge.socketPath);
    child.framer.send({ kind: 'register', sessionId: 's-1' });
    await bridge.registered;

    assert.deepEqual(bridge.pendingQuestionIds(), []);
    child.framer.send({ kind: 'question', id: 'q-1', payload: {} });
    child.framer.send({ kind: 'question', id: 'q-2', payload: {} });
    await tick(20);
    assert.deepEqual(bridge.pendingQuestionIds().sort(), ['q-1', 'q-2']);
    child.close();
  } finally {
    await bridge.close();
  }
});

test('answer() removes the question id from pendingQuestionIds', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const child = await connectChild(bridge.socketPath);
    child.framer.send({ kind: 'register', sessionId: 's-1' });
    await bridge.registered;

    child.framer.send({ kind: 'question', id: 'q-1', payload: {} });
    child.framer.send({ kind: 'question', id: 'q-2', payload: {} });
    await tick(20);

    bridge.answer('q-1', { answers: { 'hi?': 'yo' } });
    await tick(20);
    assert.deepEqual(bridge.pendingQuestionIds(), ['q-2']);

    /* Cancellation path: spec §"Wire flow end-to-end" edge case 3 —
     * /abort delivers `{cancelled:true}` for every pending qid before
     * the SIGINT chain fires. */
    bridge.answer('q-2', { answers: {}, cancelled: true });
    await tick(20);
    assert.deepEqual(bridge.pendingQuestionIds(), []);
    child.close();
  } finally {
    await bridge.close();
  }
});

/* ── close-and-reopen of the child connection ────────────────── */

test('bridge survives a child disconnect + reconnect', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    /* First child: register, send a question, then disconnect. */
    const childA = await connectChild(bridge.socketPath);
    childA.framer.send({ kind: 'register', sessionId: 's-1' });
    await bridge.registered;

    const observed: string[] = [];
    bridge.onQuestion((qid) => observed.push(qid));

    childA.framer.send({
      kind: 'question',
      id: 'q-1',
      payload: { questions: [] },
    });
    await tick(20);
    assert.deepEqual(observed, ['q-1']);

    childA.close();
    await tick(20);
    assert.equal(bridge.isConnected(), false);

    /* Second child: register again, send a question. The same
     * subscriber should still see it. */
    const childB = await connectChild(bridge.socketPath);
    childB.framer.send({ kind: 'register', sessionId: 's-1' });
    await tick(20);
    assert.equal(bridge.isConnected(), true);

    childB.framer.send({
      kind: 'question',
      id: 'q-2',
      payload: { questions: [] },
    });
    await tick(20);
    assert.deepEqual(observed, ['q-1', 'q-2']);

    /* Answer travels to the new child, not the old one. */
    bridge.answer('q-2', { answers: { 'follow-up?': 'sure' } });
    await tick(20);
    const ansB = childB.frames.find((f) => f['kind'] === 'answer');
    assert.ok(ansB, 'second child receives the answer');
    childB.close();
  } finally {
    await bridge.close();
  }
});

test('answer to a stale qid after child disconnect returns false', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const child = await connectChild(bridge.socketPath);
    child.framer.send({ kind: 'register', sessionId: 's-1' });
    await bridge.registered;
    child.framer.send({
      kind: 'question',
      id: 'q-1',
      payload: { questions: [] },
    });
    await tick(20);
    child.close();
    await tick(20);
    /* No connected child → answer cannot be delivered. */
    assert.equal(bridge.answer('q-1', { answers: {} }), false);
  } finally {
    await bridge.close();
  }
});

test('a second register on top of an active connection takes over', async () => {
  const bridge = await createAskBridge({ sessionId: 's-1' });
  try {
    const childA = await connectChild(bridge.socketPath);
    childA.framer.send({ kind: 'register', sessionId: 's-1' });
    await bridge.registered;

    /* A new child connects without childA disconnecting first. The
     * spec lets last-write-win so a fresh claude run can stomp a
     * stale one. */
    const childB = await connectChild(bridge.socketPath);
    childB.framer.send({ kind: 'register', sessionId: 's-1' });
    await tick(50);

    /* Answers now go to childB. */
    bridge.answer('q-1', { answers: {} });
    await tick(20);
    const ansB = childB.frames.find((f) => f['kind'] === 'answer');
    assert.ok(ansB, 'childB receives the answer after takeover');
    childA.close();
    childB.close();
  } finally {
    await bridge.close();
  }
});
