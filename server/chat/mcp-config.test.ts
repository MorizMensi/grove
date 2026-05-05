/**
 * Tests for the per-session `--mcp-config` tmpfile.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  buildMcpConfigContent,
  writeMcpConfig,
  type McpConfigContent,
} from './mcp-config.js';

test('buildMcpConfigContent shape names the grove-ask server', () => {
  const content = buildMcpConfigContent({
    sessionId: 's-1',
    socketPath: '/tmp/grove-chat-s-1.sock',
    askServerPath: '/opt/grove/dist/server/chat/ask-server/index.js',
  });
  assert.ok('mcpServers' in content);
  assert.ok('grove-ask' in content.mcpServers);
});

test('buildMcpConfigContent forwards socket + session id via env', () => {
  const content = buildMcpConfigContent({
    sessionId: 's-1',
    socketPath: '/tmp/grove.sock',
    askServerPath: '/opt/ask/index.js',
  });
  assert.equal(
    content.mcpServers['grove-ask'].env['GROVE_CHAT_SOCKET'],
    '/tmp/grove.sock',
  );
  assert.equal(
    content.mcpServers['grove-ask'].env['GROVE_CHAT_SESSION_ID'],
    's-1',
  );
});

test('buildMcpConfigContent uses node as the default command', () => {
  const content = buildMcpConfigContent({
    sessionId: 's-1',
    socketPath: '/tmp/x',
    askServerPath: '/opt/ask/index.js',
  });
  assert.equal(content.mcpServers['grove-ask'].command, 'node');
});

test('buildMcpConfigContent honors a custom nodeBin (tests inject process.execPath)', () => {
  const content = buildMcpConfigContent({
    sessionId: 's-1',
    socketPath: '/tmp/x',
    askServerPath: '/opt/ask/index.js',
    nodeBin: '/usr/local/bin/node',
  });
  assert.equal(content.mcpServers['grove-ask'].command, '/usr/local/bin/node');
});

test('buildMcpConfigContent puts the ask-server path in args', () => {
  const content = buildMcpConfigContent({
    sessionId: 's-1',
    socketPath: '/tmp/x',
    askServerPath: '/abs/path/index.js',
  });
  assert.deepEqual(content.mcpServers['grove-ask'].args, ['/abs/path/index.js']);
});

test('writeMcpConfig writes JSON to a tmpfile and cleanup removes it', async () => {
  const handle = await writeMcpConfig({
    sessionId: 's-1',
    socketPath: '/tmp/grove.sock',
    askServerPath: '/opt/ask/index.js',
  });
  try {
    const text = await readFile(handle.path, 'utf8');
    const parsed = JSON.parse(text) as McpConfigContent;
    assert.equal(
      parsed.mcpServers['grove-ask'].env['GROVE_CHAT_SESSION_ID'],
      's-1',
    );
  } finally {
    await handle.cleanup();
    await assert.rejects(stat(handle.path), /ENOENT/);
  }
});

test('writeMcpConfig honors a caller-supplied tmpDir without removing it', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'grove-mcp-test-'));
  try {
    const handle = await writeMcpConfig({
      sessionId: 's-1',
      socketPath: '/tmp/x',
      askServerPath: '/opt/ask/index.js',
      tmpDir: dir,
    });
    assert.equal(handle.path, join(dir, 'mcp.json'));
    await handle.cleanup();
    /* The dir we passed in should still exist; only the mcp.json
     * was removed. */
    await stat(dir);
    await assert.rejects(stat(handle.path), /ENOENT/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('cleanup is idempotent', async () => {
  const handle = await writeMcpConfig({
    sessionId: 's-1',
    socketPath: '/tmp/x',
    askServerPath: '/opt/ask/index.js',
  });
  await handle.cleanup();
  await handle.cleanup(); // must not throw
});
