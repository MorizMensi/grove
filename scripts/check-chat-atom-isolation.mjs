#!/usr/bin/env node
/*
 * Atom-isolation invariant for the chat surface.
 *
 * Spec §"What is shared and what differs" + §"Embed-mode contract":
 * the prompt-builder atoms and the run-view atoms ship as two
 * independent embed entry points (v2 markdown fences `chat-prompt`
 * and `chat-history`). Either embed must render without dragging in
 * the other half's component tree, so a doc that only embeds a
 * recorded run never bundles drag-and-drop / role-bar / palette
 * code, and vice versa.
 *
 * Rule:
 *   - prompt-builder/* and prompt-atoms/* MAY NOT import from
 *     run-atoms/* or run-view/*.
 *   - run-atoms/* and run-view/* MAY NOT import from prompt-atoms/*
 *     or prompt-builder/*.
 *   - shared-atoms/* is the explicit common ground; both halves
 *     may depend on it.
 *   - The shells (chat-shell, the future spec-renderer/*) are the
 *     composition layer and may import either side; they're
 *     excluded from the check.
 *
 * Failure prints a single FAIL line with the offending import so
 * the message is greppable in CI logs.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, posix } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHAT_ROOT = join(ROOT, 'frontend/src/app/features/chat');

const PROMPT_DIRS = ['prompt-atoms', 'prompt-builder'];
const RUN_DIRS = ['run-atoms', 'run-view'];

function fail(message) {
  console.error(`[check:chat-isolation] FAIL: ${message}`);
  process.exit(1);
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      yield* walk(full);
    } else if (entry.isFile() && /\.(ts|scss|html)$/.test(entry.name)) {
      yield full;
    }
  }
}

/* Match `import ... from '...'` and `from '...'` plus `@use '...'`
 * in scss. The capture group is the path string. */
const IMPORT_RE = /(?:import\s+[^'"]*?from|@use)\s+['"]([^'"]+)['"]/g;

function findForbiddenImports(file, source, forbidden) {
  const violations = [];
  IMPORT_RE.lastIndex = 0;
  let match;
  while ((match = IMPORT_RE.exec(source)) !== null) {
    const target = match[1];
    /* Normalize backslashes for cross-platform sanity, then check
     * each forbidden segment as a path-aware substring (preceded by
     * `/`, `..`, or start-of-string) so `chat-prompt-spec` doesn't
     * trip the `prompt` rule. */
    const normalized = target.split('\\').join('/');
    for (const dir of forbidden) {
      const re = new RegExp(`(?:^|/)${dir}(?:$|/)`);
      if (re.test(normalized)) {
        violations.push({ file, target });
        break;
      }
    }
  }
  return violations;
}

function checkBranch(roots, forbidden) {
  const all = [];
  for (const dir of roots) {
    const full = join(CHAT_ROOT, dir);
    let stats;
    try {
      stats = statSync(full);
    } catch {
      continue;
    }
    if (!stats.isDirectory()) continue;
    for (const file of walk(full)) {
      const source = readFileSync(file, 'utf8');
      const violations = findForbiddenImports(file, source, forbidden);
      if (violations.length > 0) all.push(...violations);
    }
  }
  return all;
}

const promptViolations = checkBranch(PROMPT_DIRS, RUN_DIRS);
const runViolations = checkBranch(RUN_DIRS, PROMPT_DIRS);

const all = [...promptViolations, ...runViolations];
if (all.length > 0) {
  for (const v of all) {
    const rel = v.file.replace(ROOT + '/', '');
    fail(`${rel} imports forbidden cross-branch path "${v.target}"`);
  }
}

console.log(
  '[check:chat-isolation] OK: prompt-* and run-* atom branches are isolated.',
);
