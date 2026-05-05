/**
 * Seed roles shipped with the chat surface. Mirrored from
 * design-prompting.md §"Built-in roles and blocks". Each role's
 * `allowedTools` includes `mcp__grove-ask__ask_user` so the agent
 * can prompt the question modal; `AskUserQuestion` is unconditionally
 * pushed to `disallowedTools` at spawn time regardless of role.
 *
 * Built-ins are read-only in the role selector but cloneable via
 * Duplicate. User roles persist in localStorage (see roles.store.ts).
 */

import type { Role } from '@shared/types/chat';

const ASK_TOOL = 'mcp__grove-ask__ask_user';
const READ_ONLY_TOOLS = [
  'Read',
  'Grep',
  'Glob',
  'WebFetch',
  'WebSearch',
  ASK_TOOL,
] as const;
const TDD_TOOLS = [
  ...READ_ONLY_TOOLS,
  'Edit',
  'Write',
  'Bash(git:*)',
  'Bash(npm test:*)',
  'Bash(npm run build:*)',
] as const;

export const BUILTIN_ROLES: readonly Role[] = [
  {
    id: 'plan',
    label: 'Plan',
    prefix: '/everything-claude-code:plan',
    mode: 'plan',
    allowedTools: [...READ_ONLY_TOOLS],
    description: 'Plan a feature; produce a markdown plan, no code.',
    builtin: true,
  },
  {
    id: 'code-review',
    label: 'Code review (local)',
    prefix: '/everything-claude-code:code-review',
    mode: 'default',
    allowedTools: [...READ_ONLY_TOOLS],
    builtin: true,
  },
  {
    id: 'security-review',
    label: 'Security review',
    prefix: '/security-review',
    mode: 'default',
    allowedTools: [...READ_ONLY_TOOLS],
    builtin: true,
  },
  {
    id: 'implement-tdd',
    label: 'Implement (TDD)',
    prefix: '',
    mode: 'acceptEdits',
    allowedTools: [...TDD_TOOLS],
    builtin: true,
  },
  {
    id: 'implement-broad',
    label: 'Implement (broad)',
    prefix: '',
    mode: 'acceptEdits',
    allowedTools: [...TDD_TOOLS, 'Bash', 'MultiEdit'],
    builtin: true,
  },
  {
    id: 'free-form',
    label: 'Free-form',
    prefix: '',
    mode: 'default',
    allowedTools: [...TDD_TOOLS],
    builtin: true,
  },
];

/** Default selected role id on a fresh canvas. */
export const DEFAULT_ROLE_ID = 'plan';
