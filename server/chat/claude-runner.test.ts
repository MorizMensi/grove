import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildSpawnPlan, scrubEnv } from './claude-runner.js';

const MINIMAL_REQ = {
  prompt: 'go',
  mode: 'plan',
  allowedTools: ['Read'],
  cwd: '/work/grove',
  mcpConfigPath: '/tmp/mcp-config.json',
} as const;

test('default command is `claude` and -p is first', () => {
  const plan = buildSpawnPlan(MINIMAL_REQ);
  assert.equal(plan.command, 'claude');
  assert.equal(plan.argv[0], '-p');
});

test('always sets --output-format stream-json --verbose', () => {
  const plan = buildSpawnPlan(MINIMAL_REQ);
  assert.equal(plan.argv.includes('--output-format'), true);
  const idx = plan.argv.indexOf('--output-format');
  assert.equal(plan.argv[idx + 1], 'stream-json');
  assert.equal(plan.argv.includes('--verbose'), true);
});

test('forwards permission mode', () => {
  const plan = buildSpawnPlan({ ...MINIMAL_REQ, mode: 'bypassPermissions' });
  const idx = plan.argv.indexOf('--permission-mode');
  assert.equal(plan.argv[idx + 1], 'bypassPermissions');
});

test('emits --allowedTools comma-joined', () => {
  const plan = buildSpawnPlan({
    ...MINIMAL_REQ,
    allowedTools: ['Read', 'Grep', 'Bash(git:*)'],
  });
  const idx = plan.argv.indexOf('--allowedTools');
  assert.equal(plan.argv[idx + 1], 'Read,Grep,Bash(git:*)');
});

test('omits --allowedTools when the list is empty', () => {
  const plan = buildSpawnPlan({ ...MINIMAL_REQ, allowedTools: [] });
  assert.equal(plan.argv.includes('--allowedTools'), false);
});

test('always disallows AskUserQuestion', () => {
  const plan = buildSpawnPlan(MINIMAL_REQ);
  const idx = plan.argv.indexOf('--disallowedTools');
  assert.notEqual(idx, -1);
  assert.match(plan.argv[idx + 1] ?? '', /AskUserQuestion/);
});

test('merges caller-supplied disallowedTools with AskUserQuestion', () => {
  const plan = buildSpawnPlan({
    ...MINIMAL_REQ,
    disallowedTools: ['Bash', 'WebFetch'],
  });
  const idx = plan.argv.indexOf('--disallowedTools');
  const tools = (plan.argv[idx + 1] ?? '').split(',').sort();
  assert.deepEqual(tools, ['AskUserQuestion', 'Bash', 'WebFetch'].sort());
});

test('does not duplicate AskUserQuestion if caller already supplied it', () => {
  const plan = buildSpawnPlan({
    ...MINIMAL_REQ,
    disallowedTools: ['AskUserQuestion'],
  });
  const idx = plan.argv.indexOf('--disallowedTools');
  const list = (plan.argv[idx + 1] ?? '').split(',');
  const askCount = list.filter((t) => t === 'AskUserQuestion').length;
  assert.equal(askCount, 1);
});

test('emits --append-system-prompt when an addendum is provided', () => {
  const plan = buildSpawnPlan({
    ...MINIMAL_REQ,
    systemPromptAddendum: 'Stay in plan mode.',
  });
  const idx = plan.argv.indexOf('--append-system-prompt');
  assert.equal(plan.argv[idx + 1], 'Stay in plan mode.');
});

test('omits --append-system-prompt when no addendum', () => {
  const plan = buildSpawnPlan(MINIMAL_REQ);
  assert.equal(plan.argv.includes('--append-system-prompt'), false);
});

test('terminates option parsing with -- and forwards the prompt verbatim', () => {
  const plan = buildSpawnPlan({ ...MINIMAL_REQ, prompt: '--malicious-flag bytes' });
  const last = plan.argv[plan.argv.length - 1];
  assert.equal(last, '--malicious-flag bytes');
  /* The previous arg must be `--` so claude doesn't reinterpret. */
  assert.equal(plan.argv[plan.argv.length - 2], '--');
});

test('passes --mcp-config through', () => {
  const plan = buildSpawnPlan({
    ...MINIMAL_REQ,
    mcpConfigPath: '/tmp/grove-chat-12.json',
  });
  const idx = plan.argv.indexOf('--mcp-config');
  assert.equal(plan.argv[idx + 1], '/tmp/grove-chat-12.json');
});

test('returns the requested cwd unchanged', () => {
  const plan = buildSpawnPlan({ ...MINIMAL_REQ, cwd: '/work/grove' });
  assert.equal(plan.cwd, '/work/grove');
});

test('scrubEnv drops ANTHROPIC_* keys', () => {
  const env = scrubEnv({
    PATH: '/usr/bin',
    HOME: '/Users/me',
    ANTHROPIC_API_KEY: 'secret',
    ANTHROPIC_BASE_URL: 'https://override',
    LANG: 'en_US.UTF-8',
  });
  assert.equal(env['PATH'], '/usr/bin');
  assert.equal(env['HOME'], '/Users/me');
  assert.equal(env['LANG'], 'en_US.UTF-8');
  assert.equal('ANTHROPIC_API_KEY' in env, false);
  assert.equal('ANTHROPIC_BASE_URL' in env, false);
});

test('build plan inherits scrubbed env', () => {
  const plan = buildSpawnPlan(MINIMAL_REQ, {
    parentEnv: { PATH: '/usr/bin', ANTHROPIC_API_KEY: 'secret' },
  });
  assert.equal(plan.env['PATH'], '/usr/bin');
  assert.equal('ANTHROPIC_API_KEY' in plan.env, false);
});

test('respects a custom command override', () => {
  const plan = buildSpawnPlan(MINIMAL_REQ, { command: '/tmp/fake-claude.sh' });
  assert.equal(plan.command, '/tmp/fake-claude.sh');
});
