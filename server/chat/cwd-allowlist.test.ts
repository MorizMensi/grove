import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtemp,
  mkdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createCwdAllowlist, CwdError } from './cwd-allowlist.js';

async function makeRoot(prefix = 'grove-cwd-allow-'): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix));
  return realpath(root);
}

test('returns realpath when cwd is the root itself', async () => {
  const root = await makeRoot();
  try {
    const list = createCwdAllowlist([root]);
    const real = await list.ensureAllowed(root);
    assert.equal(real, root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('returns realpath when cwd is nested under a root', async () => {
  const root = await makeRoot();
  try {
    const child = join(root, 'project');
    await mkdir(child);
    const list = createCwdAllowlist([root]);
    const real = await list.ensureAllowed(child);
    assert.equal(real, child);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects ../ traversal that escapes the root', async () => {
  const root = await makeRoot();
  try {
    const list = createCwdAllowlist([root]);
    await assert.rejects(
      () => list.ensureAllowed(join(root, '..', 'somewhere-else')),
      (err: unknown) =>
        err instanceof CwdError && err.code === 'forbidden',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects an absolute cwd outside any root', async () => {
  const root = await makeRoot();
  try {
    const list = createCwdAllowlist([root]);
    await assert.rejects(
      () => list.ensureAllowed('/etc'),
      (err: unknown) =>
        err instanceof CwdError && err.code === 'not-allowed',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects a symlink whose target escapes the root', async () => {
  const root = await makeRoot();
  const outside = await makeRoot('grove-cwd-outside-');
  try {
    await symlink(outside, join(root, 'leak'));
    const list = createCwdAllowlist([root]);
    await assert.rejects(
      () => list.ensureAllowed(join(root, 'leak')),
      (err: unknown) =>
        err instanceof CwdError && err.code === 'not-allowed',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test('rejects sibling-prefix bypass (root vs root-xyz)', async () => {
  const parent = await makeRoot();
  try {
    const root = join(parent, 'root');
    const sibling = join(parent, 'root-xyz');
    await mkdir(root);
    await mkdir(sibling);
    const list = createCwdAllowlist([root]);
    await assert.rejects(
      () => list.ensureAllowed(sibling),
      (err: unknown) =>
        err instanceof CwdError && err.code === 'not-allowed',
    );
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test('rejects NUL-laced cwd', async () => {
  const root = await makeRoot();
  try {
    const list = createCwdAllowlist([root]);
    await assert.rejects(
      () => list.ensureAllowed(`${root}\0`),
      (err: unknown) =>
        err instanceof CwdError && err.code === 'forbidden',
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('rejects everything when configured with no roots', async () => {
  const list = createCwdAllowlist([]);
  await assert.rejects(
    () => list.ensureAllowed('/tmp'),
    (err: unknown) =>
      err instanceof CwdError && err.code === 'not-allowed',
  );
});

test('matches across multiple configured roots', async () => {
  const a = await makeRoot();
  const b = await makeRoot();
  try {
    const list = createCwdAllowlist([a, b]);
    const realA = await list.ensureAllowed(a);
    const realB = await list.ensureAllowed(b);
    assert.equal(realA, a);
    assert.equal(realB, b);
  } finally {
    await rm(a, { recursive: true, force: true });
    await rm(b, { recursive: true, force: true });
  }
});

test('resolves through a symlinked root to its canonical path', async () => {
  const real = await makeRoot();
  const parent = await makeRoot('grove-cwd-link-parent-');
  try {
    const link = join(parent, 'link-root');
    await symlink(real, link);
    const list = createCwdAllowlist([link]);
    const got = await list.ensureAllowed(link);
    assert.equal(got, real);
    /* Nested access through the symlink resolves to the real path. */
    await mkdir(join(real, 'sub'));
    const sub = await list.ensureAllowed(join(link, 'sub'));
    assert.equal(sub, join(real, 'sub'));
  } finally {
    await rm(real, { recursive: true, force: true });
    await rm(parent, { recursive: true, force: true });
  }
});
