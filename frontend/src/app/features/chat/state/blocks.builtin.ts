/**
 * Seed block sources shipped with the chat surface. Twelve preset
 * blocks across six categories (behavior, output, scope, style,
 * safety, context). Mirrored from design-prompting.md §"Blocks
 * and the canvas".
 *
 * Built-ins are read-only in the palette; users may "Duplicate as
 * user block" to edit. User blocks live in localStorage (see
 * blocks.store.ts).
 */

import type { BlockSource } from '@shared/types/chat';

export const BUILTIN_BLOCKS: readonly BlockSource[] = [
  {
    id: 'behavior:ask-questions',
    category: 'behavior',
    label: 'ask-questions',
    body: 'Use the questions tool to clarify any ambiguity before producing an answer.',
    builtin: true,
  },
  {
    id: 'behavior:no-assumptions',
    category: 'behavior',
    label: 'no-assumptions',
    body: 'State assumptions explicitly; do not silently fill gaps.',
    builtin: true,
  },
  {
    id: 'output:design-doc',
    category: 'output',
    label: 'design-doc',
    body: 'Produce a markdown design document only. Do not implement.',
    builtin: true,
  },
  {
    id: 'output:single-commit',
    category: 'output',
    label: 'single-commit',
    body: 'Produce one focused commit; if the message needs "and", split it.',
    builtin: true,
  },
  {
    id: 'scope:single-file',
    category: 'scope',
    label: 'single-file',
    body: 'Limit changes to a single file. Reject scope creep.',
    builtin: true,
  },
  {
    id: 'scope:respect-feature-folder',
    category: 'scope',
    label: 'respect-feature-folder',
    body: 'Stay within the feature folder relevant to the task.',
    builtin: true,
  },
  {
    id: 'style:match-existing',
    category: 'style',
    label: 'match-existing',
    body: 'Match existing patterns and conventions; do not introduce new dependencies.',
    builtin: true,
  },
  {
    id: 'style:no-comments',
    category: 'style',
    label: 'no-comments',
    body: 'Default to no comments. Only add a comment when the WHY is non-obvious.',
    builtin: true,
  },
  {
    id: 'safety:no-destructive-shell',
    category: 'safety',
    label: 'no-destructive-shell',
    body: 'Do not run destructive shell commands. Confirm before any rm/reset/force-push.',
    builtin: true,
  },
  {
    id: 'safety:no-network',
    category: 'safety',
    label: 'no-network',
    body: 'Do not perform network calls (no curl, no fetch, no package installs).',
    builtin: true,
  },
  {
    id: 'context:read-claudemd',
    category: 'context',
    label: 'read-claudemd',
    body: 'Before starting, read `CLAUDE.md` for project conventions.',
    builtin: true,
  },
  {
    id: 'context:read-editor-design',
    category: 'context',
    label: 'read-editor-design',
    body: 'Before touching the editor, read `editor-design.md`.',
    builtin: true,
  },
];
