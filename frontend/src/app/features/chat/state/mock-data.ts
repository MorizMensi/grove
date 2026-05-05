/**
 * Mock data for the v1 visual UI. Every visual state in the design
 * is exercised by something here so the page can be eyeballed without
 * a backend. All values are stable across reloads (no random ids,
 * no clock-dependent fields) so screenshots stay diffable.
 *
 * Future passes: replace this with real chat.service.ts wiring against
 * /api/chat/*. The component contracts do not change.
 */

import type {
  BlockSource,
  ChatSessionSummary,
  PlacedBlock,
  QuestionEvent,
  RenderEvent,
  Role,
} from '@shared/types/chat';

/* ── Roles ───────────────────────────────────────────────────────── */

export const MOCK_ROLES: readonly Role[] = [
  {
    id: 'plan',
    label: 'Plan',
    prefix: '/everything-claude-code:plan',
    mode: 'plan',
    allowedTools: [
      'Read',
      'Grep',
      'Glob',
      'WebFetch',
      'WebSearch',
      'mcp__grove-ask__ask_user',
    ],
    description: 'Plan a feature; produce a markdown plan, no code.',
    builtin: true,
  },
  {
    id: 'code-review',
    label: 'Code review (local)',
    prefix: '/everything-claude-code:code-review',
    mode: 'default',
    allowedTools: [
      'Read',
      'Grep',
      'Glob',
      'WebFetch',
      'WebSearch',
      'mcp__grove-ask__ask_user',
    ],
    builtin: true,
  },
  {
    id: 'security-review',
    label: 'Security review',
    prefix: '/security-review',
    mode: 'default',
    allowedTools: [
      'Read',
      'Grep',
      'Glob',
      'WebFetch',
      'WebSearch',
      'mcp__grove-ask__ask_user',
    ],
    builtin: true,
  },
  {
    id: 'implement-tdd',
    label: 'Implement (TDD)',
    prefix: '',
    mode: 'acceptEdits',
    allowedTools: [
      'Read',
      'Grep',
      'Glob',
      'WebFetch',
      'WebSearch',
      'mcp__grove-ask__ask_user',
      'Edit',
      'Write',
      'Bash(git:*)',
      'Bash(npm test:*)',
      'Bash(npm run build:*)',
    ],
    builtin: true,
  },
  {
    id: 'implement-broad',
    label: 'Implement (broad)',
    prefix: '',
    mode: 'acceptEdits',
    allowedTools: [
      'Read',
      'Grep',
      'Glob',
      'WebFetch',
      'WebSearch',
      'mcp__grove-ask__ask_user',
      'Edit',
      'Write',
      'Bash',
      'MultiEdit',
    ],
    builtin: true,
  },
  {
    id: 'free-form',
    label: 'Free-form',
    prefix: '',
    mode: 'default',
    allowedTools: [
      'Read',
      'Grep',
      'Glob',
      'WebFetch',
      'WebSearch',
      'mcp__grove-ask__ask_user',
      'Edit',
      'Write',
      'Bash(git:*)',
    ],
    builtin: true,
  },
  {
    id: 'user-rebase-helper',
    label: 'Rebase helper',
    prefix: '',
    mode: 'default',
    allowedTools: ['Bash(git:*)', 'Read', 'mcp__grove-ask__ask_user'],
    description: 'A user-defined role for guided rebases.',
    builtin: false,
  },
];

/* ── Block sources (palette) ─────────────────────────────────────── */

export const MOCK_BLOCK_SOURCES: readonly BlockSource[] = [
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

/* ── A pre-populated canvas ──────────────────────────────────────── */

export const MOCK_CANVAS: readonly PlacedBlock[] = [
  {
    instanceId: 'canvas-1',
    sourceId: 'behavior:ask-questions',
    category: 'behavior',
    label: 'ask-questions',
    body: 'Use the questions tool to clarify any ambiguity before producing an answer.',
  },
  {
    instanceId: 'canvas-2',
    sourceId: 'output:design-doc',
    category: 'output',
    label: 'design-doc',
    body: 'Produce a markdown design document only. Do not implement.',
  },
  {
    instanceId: 'canvas-3',
    sourceId: null,
    category: null,
    label: null,
    body: 'I want to add a chat surface to Grove. Look at editor-design.md for the existing patterns first, then sketch how the prompt builder fits next to the run view.',
  },
  {
    instanceId: 'canvas-4',
    sourceId: 'scope:respect-feature-folder',
    category: 'scope',
    label: 'respect-feature-folder',
    body: 'Stay within the feature folder relevant to the task.',
  },
  {
    instanceId: 'canvas-5',
    sourceId: 'context-block',
    category: 'context',
    label: 'design-prompting.md',
    body: 'Before starting, read `design-prompting.md`.',
    contextPath: 'design-prompting.md',
  },
];

/* ── Allowlisted cwds ────────────────────────────────────────────── */

export const MOCK_CWDS: readonly string[] = [
  '~/projects/file-viewer',
  '~/projects/grove-plugins',
  '~/work/internal-wiki',
];

export const MOCK_DEFAULT_CWD = '~/projects/file-viewer';

/* ── Recorded run, exercising every event kind ──────────────────── */

export const MOCK_RECORDED_EVENTS: readonly RenderEvent[] = [
  {
    kind: 'tool',
    id: 't1',
    toolName: 'Read',
    status: 'done',
    elapsedMs: 2300,
    summary: 'Read editor-design.md (8.4 KB)',
  },
  {
    kind: 'thinking',
    id: 'th1',
    body: 'The editor design uses a phase-based plan with checkboxes. The chat surface should mirror that structure: lay out phases (backend, frontend, tokens, run-view) and call out the embed-mode constraints up front so they are not bolted on at the end.',
    elapsedMs: 3100,
  },
  {
    kind: 'tool',
    id: 't2',
    toolName: 'Grep',
    status: 'done',
    elapsedMs: 1100,
    summary: '"editor-design" — 6 hits across 4 files',
    snippet:
      'CLAUDE.md:42:editor-design.md is the source of truth for editor work\nCHANGELOG.md:18:see editor-design.md for the migration shape\nfrontend/src/app/features/editor/editor.component.ts:11:// see editor-design.md\nfrontend/src/app/features/editor/save.service.ts:4:// per editor-design.md',
  },
  {
    kind: 'text',
    id: 'tx1',
    streaming: false,
    body:
      "Here's the plan I have in mind:\n\n## Phase 1 — Backend\n\nAdd `server/chat/*` mirroring the `documents.ts` gate order. Spawn `claude -p` against an allowlisted cwd, relay stream-JSON over SSE, manage the per-session unix socket for `grove-ask`.\n\n## Phase 2 — Frontend atoms\n\nBuild the prompt-builder atoms (chip, canvas, palette, role-bar) and the run-view atoms (event cards, run header, question modal). Keep prompt-atoms and run-atoms isolated so a `chat-history` embed never imports chip/DnD code.\n\n## Phase 3 — Compose\n\nWire the route shell and add the session-list rail. Replay mode reuses the run-view with a single boolean flag.",
  },
  {
    kind: 'tool',
    id: 't3',
    toolName: 'Bash',
    status: 'error',
    elapsedMs: 4200,
    summary: 'npm run lint — exit 1',
    snippet:
      'frontend/src/app/features/chat/atoms/block-chip.component.ts:42:7\n  Error: Unexpected console statement (no-console)\n\n  41 |     this.handleDrop(payload);\n> 42 |     console.log("dropped", payload);\n     |       ^^^^^^^^^^^\n  43 |   }\n\n✖ 1 problem (1 error, 0 warnings)',
  },
  {
    kind: 'question',
    id: 'q1',
    resolved: true,
    payload: [
      {
        question: 'How should we split the implementation PRs?',
        header: 'split',
        multiSelect: false,
        options: [
          {
            label: 'One PR with all changes',
            description: 'A single review thread; easier to land in one shot.',
            preview: '$ git log --oneline\nabc123 feat(chat): add chat surface',
          },
          {
            label: 'Two stacked PRs',
            description: 'Refactor first, then feature on top.',
            preview:
              '$ git log --oneline\nbcd234 feat(chat): chat surface\nabc123 refactor: extract atom isolation',
          },
          {
            label: 'Three PRs, one per concern',
            description: 'Tokens, then prompt builder, then run view.',
          },
        ],
      },
      {
        question: 'Which test runner should we wire first?',
        header: 'tests',
        multiSelect: true,
        options: [
          {
            label: 'Frontend (Karma)',
            description: 'Run the prompt-assembly + reducer specs.',
          },
          {
            label: 'Server (node:test)',
            description: 'Run the request-shape and CSRF gate specs.',
          },
          {
            label: 'Integration (fake claude)',
            description: 'Run the SSE-replay + abort + question specs.',
          },
        ],
      },
      {
        question: 'Anything else worth flagging?',
        header: 'note',
        multiSelect: false,
        options: [
          {
            label: 'No, proceed',
            description: 'Skip free-form note.',
          },
        ],
      },
    ],
    answers: {
      'How should we split the implementation PRs?': {
        selected: ['Two stacked PRs'],
      },
      'Which test runner should we wire first?': {
        selected: ['Frontend (Karma)', 'Server (node:test)'],
      },
      'Anything else worth flagging?': {
        selected: [],
        typedText:
          'I want one PR with two stacked commits, not two PRs. Keep the review thread tight.',
      },
    },
  },
  {
    kind: 'tool',
    id: 't4',
    toolName: 'Read',
    status: 'aborted',
    elapsedMs: 200,
    summary: 'Read CLAUDE.md (interrupted)',
  },
  {
    kind: 'text',
    id: 'tx2',
    streaming: false,
    body:
      'Great. With the stacked-commit choice and Karma + node:test wired first, here is the concrete next step: stub the `chat-shell.component.ts` route and verify the SCSS tokens cascade. Once that frame is up, we can `npm run build:all` and look at it.',
  },
  {
    kind: 'result',
    id: 'r1',
    body:
      'Plan locked: stacked commits, frontend + server tests first, no extra notes beyond the typed clarification. Ready to begin Phase 1.',
    costUsd: 0.0123,
    tokensIn: 12000,
    tokensOut: 4000,
  },
];

/* ── A streaming/in-flight run for the live demo ─────────────────── */

export const MOCK_LIVE_EVENTS: readonly RenderEvent[] = [
  {
    kind: 'tool',
    id: 'lt1',
    toolName: 'Read',
    status: 'done',
    elapsedMs: 1800,
    summary: 'Read design-prompting.md (62 KB)',
  },
  {
    kind: 'tool',
    id: 'lt2',
    toolName: 'Glob',
    status: 'done',
    elapsedMs: 410,
    summary: 'Glob frontend/src/app/features/chat/** — 0 matches',
    snippet: '(no files yet)',
  },
  {
    kind: 'thinking',
    id: 'lth1',
    body:
      'The design lives in design-prompting.md. There are no files in features/chat yet, so this is a green-field implementation. The atom-isolation rule is the one I need to internalize before writing imports.',
    elapsedMs: 1900,
  },
  {
    kind: 'tool',
    id: 'lt3',
    toolName: 'Bash',
    status: 'running',
    summary: 'npm run build:all (12s elapsed)',
    snippet: '...\n[frontend] Compiling shared/types/chat.ts',
  },
  {
    kind: 'text',
    id: 'ltx1',
    streaming: true,
    body:
      "I'll start with the SCSS tokens, then the shared types file, then the atomic components in `features/chat/atoms/`. Let me",
  },
];

/* ── Aborted / timeout / error terminal cards (separately demoed) ─ */

export const MOCK_TERMINAL_ABORTED: RenderEvent = {
  kind: 'terminal',
  id: 'term-aborted',
  status: 'aborted',
  message: 'Run aborted by user.',
};

export const MOCK_TERMINAL_TIMEOUT: RenderEvent = {
  kind: 'terminal',
  id: 'term-timeout',
  status: 'timeout',
  message: 'Run hit the 30-minute wall clock and was terminated.',
};

export const MOCK_TERMINAL_ERROR: RenderEvent = {
  kind: 'terminal',
  id: 'term-error',
  status: 'error',
  message:
    'spawn ENOENT — could not find `claude` on PATH. Check your installation or set CLAUDE_BIN.',
};

/* ── Sessions (for the rail) ─────────────────────────────────────── */

export const MOCK_SESSIONS: readonly ChatSessionSummary[] = [
  {
    id: 'live-1',
    header: {
      role: 'Plan',
      mode: 'plan',
      cwd: '~/projects/file-viewer',
      status: 'running',
      startedAt: '2026-05-05T12:14:00Z',
      durationMs: 12400,
      costUsd: 0.0034,
      tokensIn: 4200,
      tokensOut: 600,
    },
  },
  {
    id: 'replay-1',
    header: {
      role: 'Plan',
      mode: 'plan',
      cwd: '~/projects/file-viewer',
      status: 'done',
      startedAt: '2026-05-05T11:48:00Z',
      endedAt: '2026-05-05T11:50:32Z',
      durationMs: 152000,
      costUsd: 0.0123,
      tokensIn: 12000,
      tokensOut: 4000,
      cacheTokens: 8000,
    },
  },
  {
    id: 'replay-2',
    header: {
      role: 'Code review (local)',
      mode: 'default',
      cwd: '~/projects/file-viewer',
      status: 'done',
      startedAt: '2026-05-05T10:22:00Z',
      endedAt: '2026-05-05T10:24:11Z',
      durationMs: 131000,
      costUsd: 0.0089,
      tokensIn: 8800,
      tokensOut: 2100,
    },
  },
  {
    id: 'replay-3',
    header: {
      role: 'Implement (TDD)',
      mode: 'acceptEdits',
      cwd: '~/projects/grove-plugins',
      status: 'aborted',
      startedAt: '2026-05-05T09:55:00Z',
      endedAt: '2026-05-05T09:56:48Z',
      durationMs: 108000,
      costUsd: 0.0042,
      tokensIn: 4400,
      tokensOut: 800,
    },
  },
  {
    id: 'replay-4',
    header: {
      role: 'Free-form',
      mode: 'default',
      cwd: '~/work/internal-wiki',
      status: 'error',
      startedAt: '2026-05-04T22:18:00Z',
      endedAt: '2026-05-04T22:18:02Z',
      durationMs: 2000,
      costUsd: 0,
      tokensIn: 0,
      tokensOut: 0,
    },
  },
];

/* ── A pending "live" question payload (drives the modal preview) ─ */

export const MOCK_PENDING_QUESTION: QuestionEvent = {
  kind: 'question',
  id: 'pending-1',
  resolved: false,
  payload: [
    {
      question: 'How should we split the implementation PRs?',
      header: 'split',
      multiSelect: false,
      options: [
        {
          label: 'One PR with all changes',
          description: 'A single review thread; easier to land in one shot.',
          preview:
            '$ git log --oneline\nabc123 feat(chat): add chat surface',
        },
        {
          label: 'Two stacked PRs',
          description: 'Refactor first, then feature on top.',
          preview:
            '$ git log --oneline\nbcd234 feat(chat): chat surface\nabc123 refactor: extract atom isolation',
        },
        {
          label: 'Three PRs, one per concern',
          description: 'Tokens, then prompt builder, then run view.',
        },
      ],
    },
    {
      question: 'Which test runner should we wire first?',
      header: 'tests',
      multiSelect: true,
      options: [
        {
          label: 'Frontend (Karma)',
          description: 'Run the prompt-assembly + reducer specs.',
        },
        {
          label: 'Server (node:test)',
          description: 'Run the request-shape and CSRF gate specs.',
        },
        {
          label: 'Integration (fake claude)',
          description: 'Run the SSE-replay + abort + question specs.',
        },
      ],
    },
  ],
};
