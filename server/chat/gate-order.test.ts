/**
 * Gate-order regression suite for `chat-router.ts`.
 *
 * The router stack is `requireChat → csrfOrigin → handler`. The order
 * is load-bearing for two reasons:
 *
 * 1. Visibility: `requireChat` returns **404** when chat is disabled.
 *    Any earlier gate that returns 403/415 would leak the chat surface
 *    exists. The gate must run *first*.
 * 2. Correctness: `csrfOrigin` returns 403 for cross-origin requests.
 *    Body parsers (added in later phases) must come after, otherwise
 *    a forged Origin can still reach a 413/400 from the parser before
 *    the CSRF check fires.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

import { chatRouter } from './chat-router.js';

interface Harness {
  url: string;
  close: () => Promise<void>;
}

async function spin(allowChat: boolean): Promise<Harness> {
  const app = express();
  const router = chatRouter({ allowChat });
  router.get('/marker', (_req, res) => res.json({ ok: true }));
  router.post('/marker', (_req, res) => res.json({ ok: true }));
  app.use('/api/chat', router);
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      ),
  };
}

test('chat off → unknown chat path returns 404', async () => {
  const h = await spin(false);
  try {
    const r = await fetch(`${h.url}/api/chat/marker`);
    assert.equal(r.status, 404);
    assert.deepEqual(await r.json(), { error: 'not-found' });
  } finally {
    await h.close();
  }
});

test('chat off → POST chat path also returns 404 (no Origin leak)', async () => {
  const h = await spin(false);
  try {
    /* No Origin header — would normally 403 from csrfOrigin if it ran
     * first. The 404 from requireChat MUST take precedence so a passive
     * attacker cannot probe by status code. */
    const r = await fetch(`${h.url}/api/chat/marker`, { method: 'POST' });
    assert.equal(r.status, 404);
  } finally {
    await h.close();
  }
});

test('chat on, missing Origin → 403 bad-origin', async () => {
  const h = await spin(true);
  try {
    /* No Origin header at all. csrfOrigin treats it as a mismatch. */
    const r = await fetch(`${h.url}/api/chat/marker`);
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: 'bad-origin' });
  } finally {
    await h.close();
  }
});

test('chat on, mismatched Origin → 403 bad-origin', async () => {
  const h = await spin(true);
  try {
    const r = await fetch(`${h.url}/api/chat/marker`, {
      headers: { origin: 'http://evil.example.com' },
    });
    assert.equal(r.status, 403);
    assert.deepEqual(await r.json(), { error: 'bad-origin' });
  } finally {
    await h.close();
  }
});

test('chat on, matching Origin → handler runs', async () => {
  const h = await spin(true);
  try {
    const r = await fetch(`${h.url}/api/chat/marker`, {
      headers: { origin: h.url },
    });
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { ok: true });
  } finally {
    await h.close();
  }
});
