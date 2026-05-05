/**
 * Tests for the grove-ask RPC handler. The schema mirror is
 * load-bearing — drift between AskUserQuestion and ask_user would
 * trip the model during clarifying turns — so the schema asserts
 * pin every field in the spec. The handler asserts cover the
 * happy path, unknown-tool errors, and the queue logic for a
 * second concurrent call.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ASK_USER_INPUT_SCHEMA,
  ASK_USER_TOOL_DESCRIPTOR,
  ASK_USER_TOOL_NAME,
  PROTOCOL_VERSION,
  SERVER_INFO,
  makeRpcHandler,
  type AskInvoker,
  type JsonRpcRequest,
} from './protocol.js';
import { makeAskInvoker } from './index.js';
import { wrapJsonlStream, type Frame, type JsonlFramer } from './socket.js';
import { Duplex } from 'node:stream';

/* ── ask_user schema mirrors AskUserInput ─────────────────────── */

test('ask_user schema requires `questions` array', () => {
  assert.deepEqual(ASK_USER_INPUT_SCHEMA.required, ['questions']);
  assert.equal(ASK_USER_INPUT_SCHEMA.type, 'object');
  assert.equal(ASK_USER_INPUT_SCHEMA.additionalProperties, false);
});

test('questions has 1–4 cardinality', () => {
  const questions = ASK_USER_INPUT_SCHEMA.properties.questions;
  assert.equal(questions.type, 'array');
  assert.equal(questions.minItems, 1);
  assert.equal(questions.maxItems, 4);
});

test('each question requires question/header/multiSelect/options', () => {
  const item = ASK_USER_INPUT_SCHEMA.properties.questions.items;
  assert.deepEqual(
    [...item.required].sort(),
    ['question', 'header', 'multiSelect', 'options'].sort(),
  );
});

test('header is capped at 12 chars', () => {
  const header = ASK_USER_INPUT_SCHEMA.properties.questions.items
    .properties.header;
  assert.equal(header.type, 'string');
  assert.equal(header.maxLength, 12);
});

test('options has 2–4 cardinality and required label/description', () => {
  const options = ASK_USER_INPUT_SCHEMA.properties.questions.items
    .properties.options;
  assert.equal(options.type, 'array');
  assert.equal(options.minItems, 2);
  assert.equal(options.maxItems, 4);
  const opt = options.items;
  assert.deepEqual(
    [...opt.required].sort(),
    ['label', 'description'].sort(),
  );
});

test('option preview is allowed but not required', () => {
  const opt = ASK_USER_INPUT_SCHEMA.properties.questions.items.properties
    .options.items;
  assert.equal(opt.properties.preview.type, 'string');
  assert.equal(opt.required.includes('preview'), false);
});

test('tool descriptor wraps the schema as inputSchema', () => {
  assert.equal(ASK_USER_TOOL_DESCRIPTOR.name, ASK_USER_TOOL_NAME);
  assert.equal(ASK_USER_TOOL_DESCRIPTOR.name, 'ask_user');
  assert.equal(
    ASK_USER_TOOL_DESCRIPTOR.inputSchema,
    ASK_USER_INPUT_SCHEMA,
  );
  assert.match(ASK_USER_TOOL_DESCRIPTOR.description, /clarif/i);
});

/* ── RPC handler ─────────────────────────────────────────────── */

const STUB_INVOKER: AskInvoker = {
  invokeAskUser: async () => ({ answers: { 'q?': 'a' } }),
};

test('initialize responds with protocolVersion and serverInfo', async () => {
  const rpc = makeRpcHandler(STUB_INVOKER);
  const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize' });
  assert.ok(res);
  const result = res!.result as {
    protocolVersion: string;
    serverInfo: { name: string; version: string };
    capabilities: { tools: unknown };
  };
  assert.equal(result.protocolVersion, PROTOCOL_VERSION);
  assert.equal(result.serverInfo.name, SERVER_INFO.name);
  assert.equal(result.serverInfo.version, SERVER_INFO.version);
  assert.ok(result.capabilities.tools);
});

test('tools/list returns the single ask_user descriptor', async () => {
  const rpc = makeRpcHandler(STUB_INVOKER);
  const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const result = res!.result as { tools: { name: string }[] };
  assert.equal(result.tools.length, 1);
  assert.equal(result.tools[0].name, 'ask_user');
});

test('tools/call dispatches to invokeAskUser', async () => {
  const calls: unknown[] = [];
  const rpc = makeRpcHandler({
    invokeAskUser: async (args) => {
      calls.push(args);
      return { answers: { 'foo?': 'bar' } };
    },
  });
  const res = await rpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'ask_user', arguments: { questions: [] } },
  });
  assert.deepEqual(calls, [{ questions: [] }]);
  const result = res!.result as { content: { type: string; text: string }[] };
  assert.equal(result.content[0].type, 'text');
  assert.deepEqual(JSON.parse(result.content[0].text), {
    answers: { 'foo?': 'bar' },
  });
});

test('tools/call with unknown tool returns -32601', async () => {
  const rpc = makeRpcHandler(STUB_INVOKER);
  const res = await rpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'mystery', arguments: {} },
  });
  assert.equal(res!.error?.code, -32601);
  assert.match(res!.error!.message, /unknown tool/);
});

test('unknown method returns -32601', async () => {
  const rpc = makeRpcHandler(STUB_INVOKER);
  const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'mystery' });
  assert.equal(res!.error?.code, -32601);
});

test('notification (id absent) returns null', async () => {
  const rpc = makeRpcHandler(STUB_INVOKER);
  const res = await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' } as JsonRpcRequest);
  assert.equal(res, null);
});

test('invokeAskUser failures surface as JSON-RPC errors', async () => {
  const rpc = makeRpcHandler({
    invokeAskUser: async () => {
      throw new Error('bridge closed');
    },
  });
  const res = await rpc({
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: 'ask_user', arguments: {} },
  });
  assert.equal(res!.error?.code, -32000);
  assert.match(res!.error!.message, /bridge closed/);
});

/* ── makeAskInvoker queue + reject-on-close ───────────────────── */

class Loopback extends Duplex {
  outgoing: string[] = [];
  recv(text: string): void {
    this.push(Buffer.from(text, 'utf8'));
  }
  override _read(): void {}
  override _write(
    chunk: Buffer,
    _enc: string,
    cb: (err?: Error | null) => void,
  ): void {
    this.outgoing.push(chunk.toString('utf8'));
    cb();
  }
}

const tick = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

function paired(): { framer: JsonlFramer; lp: Loopback } {
  const lp = new Loopback();
  const framer = wrapJsonlStream(lp);
  return { framer, lp };
}

test('invoker dispatches a single question and resolves on matching answer', async () => {
  const { framer, lp } = paired();
  const invoker = makeAskInvoker(framer);

  const promise = invoker.invokeAskUser({ questions: [{ question: 'hi?' }] });
  await tick();

  const sent = JSON.parse(lp.outgoing[0]) as Frame;
  assert.equal(sent['kind'], 'question');
  assert.match(String(sent['id']), /^q-1$/);

  lp.recv(`{"kind":"answer","id":"${sent['id']}","result":{"answers":{"hi?":"yo"}}}\n`);
  const out = await promise;
  assert.deepEqual(out, { answers: { 'hi?': 'yo' } });
});

test('second invocation queues until the first resolves', async () => {
  const { framer, lp } = paired();
  const invoker = makeAskInvoker(framer);

  const a = invoker.invokeAskUser({ questions: [{ question: 'a?' }] });
  const b = invoker.invokeAskUser({ questions: [{ question: 'b?' }] });
  await tick();

  /* Only the first question was sent — the second is queued. */
  assert.equal(lp.outgoing.length, 1);

  /* Resolve the first; the second should now be sent. */
  const sentA = JSON.parse(lp.outgoing[0]) as { id: string };
  lp.recv(`{"kind":"answer","id":"${sentA.id}","result":{"answers":{}}}\n`);
  await a;
  await tick();
  assert.equal(lp.outgoing.length, 2);

  /* Resolve the second. */
  const sentB = JSON.parse(lp.outgoing[1]) as { id: string };
  lp.recv(`{"kind":"answer","id":"${sentB.id}","result":{"answers":{}}}\n`);
  await b;
});

test('bridge close rejects pending calls', async () => {
  const { framer, lp } = paired();
  const invoker = makeAskInvoker(framer);
  const promise = invoker.invokeAskUser({ questions: [{ question: 'q?' }] });
  await tick();
  lp.destroy();
  await assert.rejects(promise, /bridge closed/);
});
