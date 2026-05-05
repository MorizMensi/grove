# Chat Surface Design

> Status: design draft, v1 target. Not yet implemented.
> Sibling document to `editor-design.md`.

## Overview

Grove gains a new browser surface, mounted at `/chat`, that drives
`claude -p` against an operator-allowlisted working directory and
streams the resulting agent run back into the page. It is a
single-user, localhost-only feature — the same trust model as the
rest of Grove. The agent's stream-JSON output renders in real time
as a sequence of typed event cards, mirroring what
`claude-pretty` produces in the terminal but with affordances the
terminal cannot offer: cancellable runs, an interactive answer
modal for clarifying questions, and a much richer prompt builder.

The prompt builder is the centrepiece. Rather than typing the whole
request into a single textarea, the user composes a prompt out of
**roles** (a slash-command-style prefix that frames the run) and an
ordered list of **blocks** (reusable, colored fragments dragged in
from a palette, freely reorderable, individually editable). The
playground produces one assembled string which is what actually
gets sent to the agent — there is no hidden prompt magic, the
preview pane shows the exact bytes that will hit the wire.

**Two halves, both reusable.** The chat surface has two distinct
visual atoms: the **prompt builder** (role + palette + canvas +
assembled preview) and the **run / event log** (header + tool
cards + streaming text + question handling). v1 ships them
side-by-side at `/chat` plus a session-list rail for replaying
past runs. v2 reuses the same atoms as embeddable widgets inside
markdown documents — like a `mermaid` block but for an agent run:
a `chat-prompt` fence renders the builder alone, a `chat-history`
fence renders a recorded run alone, and a `chat` fence stacks
them. Every visual decision in this doc is taken with both
surface modes in mind so the same atoms carry over without
rework. Replay mode (route-level historical browser) and
`chat-history` embed are the *same component path* with a
different host.

This document specifies what to build, where it lives in the
repo, and how it looks. It does not commit to an implementation
schedule; the feature is gated behind two CLI flags
(`--allow-chat`, `--chat-root`) and returns 404 everywhere when
those flags are absent, so it can land incrementally without
affecting any existing Grove user.

### What ships in v1

The browser surface, the start/stream/abort/answer endpoints, the
SSE event relay, the `grove-ask` MCP server that lets the agent
ask the user a question, multiple parallel sessions pinned to
allowlisted cwds, and the prompt playground (roles + blocks +
canvas) with a seed set of built-in roles and blocks. The role is
the single source of truth for what the agent is allowed to do:
each role carries its own `allowedTools` list and
`permissionMode`, the same way the helpers in `~/.zshrc`
(`pandoc-help`, `git-help`, `port-forward-help`) hardcode their
own tool surface in the shell function. The server does not
constrain or filter the role's tool set — it forwards what the
client asked for.

### What v1 explicitly does not do

No multi-user authentication, no remote access, no shared sessions.
No mid-run mode switching — the permission mode is chosen at start
and is fixed for the run (live switching would require the
`@anthropic-ai/claude-code` Agent SDK rather than headless
`claude -p`, and is parked for v2). No persistent thread history
beyond the raw JSONL log files written to `~/.cache/grove-chat/`,
no replay UI, no resume. None of this is intended to replace the
CLI for daily work; the surface is for repeatable, parameterized
runs and for sharing prompt patterns across projects.

The markdown embed atoms (`chat-prompt`, `chat-history`, `chat`)
are v2; v1 builds the components in a way that makes the v2 lift
mechanical, but only the route surface ships in v1.

## Design principles

These restate Grove's existing principles
([docs/design/styleguide.md](docs/design/styleguide.md),
[docs/design/overview.md](docs/design/overview.md)) for the chat
surface. The hard constraint is that both halves of the chat UI
— prompt builder and run/event log — must work as v1 panes *and*
as standalone embedded widgets in v2 markdown documents. Every
rule is checked against three questions:

1. Does it look right inside Grove's chrome at `/chat`?
2. Does the prompt builder, rendered alone inside a 65 ch
   markdown column, still look right without bringing
   route-level layout assumptions?
3. Does the run/event log, rendered alone inside the same
   column, still look right with no builder above it?

If a rule fails (2) or (3), it goes back into the design.

1. **Reuse before invent.** Cards use `--color-bg-surface` and
   `--radius-lg`. Modals reuse
   `frontend/src/app/shared/modal/`. Markdown in assistant text
   goes through `doclang/`. Sidebars mirror `file-sidebar/`.
   The chat surface adds a chip primitive and a category-color
   group; everything else is wiring.
2. **Tokens only, never hex.** Component CSS reads
   `var(--color-cat-behavior-bg)`, never `#dbeafe`. Theming
   for the chat surface is the same find-and-replace as the
   wiki body.
3. **Embed-ready by construction, in two halves.** No component
   owns the viewport. The prompt builder and the run view are
   *separately* embeddable — each renders correctly inside a
   `max-width: 65ch` parent without the other present.
   Layout-level shells (panes, sticky bars, route shell) live
   one level above the reusable atoms.
4. **Native first.** HTML5 drag-and-drop, native `<dialog>`
   where it already works, native `<details>` for collapsibles.
   No DnD library, no portal library.
5. **AAA on body, AA on UI.** All assistant prose passes 7:1
   against `--color-bg-surface` in both modes; chips and
   buttons pass 4.5:1 (text) and 3:1 (focus rings).
6. **Reduced motion is first class.** Drag transitions, the
   streaming caret blink, the status spinner, and the
   thinking-expand animation all collapse to instant under
   `prefers-reduced-motion: reduce`. The streaming caret
   becomes a static block.
7. **Print is a target, not an afterthought.** A printed chat
   surface is the assembled prompt followed by the result text
   — no chips, no chrome, no run controls.

## Architecture

```
Browser (Angular SPA, /chat)
   │   prompt builder · run view · question modal
   │
   │   HTTP: start, abort, answer, list      SSE: stream
   ▼
Grove Express server (server/chat/*)
   │   session manager · cwd allowlist · server-preset registry
   │   spawns ▼                                   ▲ unix socket
                                                   │
   claude -p --output-format stream-json --verbose --mcp-config <tmp>
   │   stdout: JSONL events
   │
   ▼
   grove-ask MCP server (stdio child of claude)
      exposes ask_user; bridges questions/answers to Express via
      a per-session unix socket (mode 0600, /tmp/grove-chat-<sid>.sock)
```

The interesting wrinkle is that `AskUserQuestion`, the built-in
Claude Code tool for clarifying questions, runs inside the agent
and has no built-in way to surface its prompt to a browser. The
fix is to ship our own MCP server, `grove-ask`, that exposes an
`ask_user` tool with the same input shape as `AskUserQuestion`,
and force the agent to use it: `--disallowedTools AskUserQuestion`
disables the built-in tool, the MCP server is registered through
`--mcp-config`, and each preset's system-prompt addendum reminds
the model to call `mcp__grove-ask__ask_user` for clarifications.
The MCP child connects to a per-session unix socket whose path
Express creates ahead of the spawn and passes via env. Every
question becomes a JSONL frame on the socket; Express forwards it
to the SSE stream as a synthetic event; the browser shows a modal;
the user's answer comes back in via `POST /answer` and Express
writes it back over the socket, unblocking the tool call.

## The two surface modes

### Route mode — `/chat`

Full-viewport, two-pane experience that replaces the wiki
content area but keeps Grove's breadcrumbs/header. The route
component opens onto:

```
┌──────────────────────────────────────────────────────────┐
│ Grove · breadcrumbs · header tools (theme, edit, …)      │  ← existing chrome
├──────────────────────────────────────────────────────────┤
│ ┌──────────┐ ┌──────────────────┐ ┌────────────────────┐ │
│ │ Sessions │ │ Prompt builder   │ │ Run view           │ │
│ │  (left   │ │ (role, palette,  │ │ (events, modal     │ │
│ │   rail)  │ │  canvas, prev.)  │ │  target, header)   │ │
│ └──────────┘ └──────────────────┘ └────────────────────┘ │
└──────────────────────────────────────────────────────────┘
```

A "New run" button at the top of the session rail opens an
empty builder. Clicking a past session loads the run view in
**replay mode** (see [Run history and replay](#run-history-and-replay)).
On narrow viewports the rail collapses to a drawer.

### Embed mode — three fence flavours (v2)

The same markdown pipeline (`doclang`) gains three opt-in
code-fence languages. They share token + atom code; only the
renderer entry point and the input shape differ.

#### `chat-prompt` — the builder, alone

````md
```chat-prompt
role: plan
cwd: ~/projects/file-viewer
blocks:
  - behavior:ask-questions
  - output:design-doc
  - context: editor-design.md
body: |
  Produce a design doc for ...
```
````

Renders read-only by default: chips, an assembled-preview
disclosure, and a `[▶ Run ]` button that — by default —
navigates to `/chat` with the spec preloaded rather than
running inline. Authors who want a runnable inline widget opt
in with `inline-run: true`. The opt-in never re-enables
editing the canvas, only the Run button.

#### `chat-history` — the run / event log, alone

````md
```chat-history
src: ~/.cache/grove-chat/2026-05-05T12-14-37.jsonl
header:
  role: plan
  mode: plan
  cwd: ~/projects/file-viewer
collapsed: false
```
````

Renders the recorded run view: header, event list, frozen
tool cards, assistant markdown, thinking blocks (closed by
default), the final result. Pure read-only — no abort
button, no streaming caret, no live regions. Question events
render as inline cards (see
[Inline question card](#inline-question-card-replay-and-chat-history-embeds)).

`src` may be a path under the wiki root (resolved through
Grove's existing `ensureInside` containment) or inlined JSONL
via `events: |` instead of `src:`.

#### `chat` — both, stacked

Sugar that mounts a `chat-prompt` block followed by a
`chat-history` block. Either half may be omitted, in which
case it's exactly equivalent to the corresponding
single-flavour fence.

### What is shared and what differs

| Concern | Shared atom | Route mode | `chat-prompt` embed | `chat-history` embed |
|---|---|---|---|---|
| Block chip | `<grove-chat-block-chip>` | drag enabled, editable | drag hidden, read-only | n/a |
| Canvas | `<grove-chat-canvas>` | `readonly=false` | `readonly=true` (default) | n/a |
| Assembled-prompt preview | `<grove-chat-prompt-preview>` | open by default | collapsed by default | n/a |
| Run view | `<grove-chat-run-view>` | live SSE source | n/a (or inline-run opt-in) | recorded JSONL source |
| Run header | `<grove-chat-run-header>` | full row, abort button | n/a | compact, no abort |
| Event list | `<grove-chat-event-list>` | virtual-scroll, live updates | n/a | virtual-scroll, static |
| Tool / text / thinking / result cards | `<grove-chat-event-{tool,text,thinking,result}>` | identical | n/a | identical |
| Question handling | `<grove-chat-event-question>` + `<question-modal>` | live modal | n/a | inline historical card |
| Role / mode / cwd pickers | `<grove-chat-role-bar>` | full | summary chip, click expands | n/a |
| Run button | `<grove-chat-run-button>` | primary action | "navigate to /chat with preload" by default | n/a |

The two embed atoms (`<grove-chat-prompt-spec>` and
`<grove-chat-history-spec>`) live in `spec-renderer/` and each
consumes only the atoms it needs. `<grove-chat-prompt-spec>`
does not import any run-view atom.
`<grove-chat-history-spec>` does not import any
prompt-builder atom. This separation is enforced by the
file-tree split in [Frontend](#frontend) and verified by
`scripts/check-chat-atom-isolation.mjs`. See
[Embed-mode contract](#embed-mode-contract) for the full
rules.

## Layout

### Route mode — desktop ≥ 1280 px

Three columns. The chat shell breaks out of the
`wiki-content` max-width and lays itself out across the
viewport (modulo the existing content padding).

| Region | Width | Notes |
|---|---|---|
| Session rail | `260px` | matches Grove's existing sidebar width |
| Gap | `var(--space-6)` (24 px) | |
| Builder pane | `minmax(420px, 1fr)` | sticky top inside the pane |
| Gap | `var(--space-6)` (24 px) | |
| Run pane | `minmax(420px, 1.4fr)` | scrolls independently |

All three get `min-height: 0` so independent scrolling works
inside CSS Grid. Minimum viewport for the three-column layout
is `260 + 24 + 420 + 24 + 420 = 1148 px` plus content padding
— hence the 1280 px breakpoint.

### Route mode — narrow desktop 1024–1279 px

Two columns visible by default; the session rail collapses to
a 48 px hamburger column showing only status dots for the most
recent runs. Clicking the hamburger expands the rail back to
260 px as a temporary overlay (does not push the panes), with
a backdrop and click-outside-to-close. The user can also "pin
open" the rail at this width via a small pin icon — pinned
state persists in `localStorage` so a wide-monitor user
returning to a narrower screen keeps their preference.

### Route mode — tablet 768–1023 px

Session rail collapses to a drawer (same pattern as Grove's
existing file sidebar: 280 px wide, slide-in over the content,
backdrop, click-outside dismisses). Builder and run view
stack — builder on top. The builder collapses to its
run-summary line once the user clicks Run, so the run view
dominates the viewport.

### Route mode — mobile ≤ 767 px

Tabbed: a single segmented control switches between
**Sessions**, **Build**, and **Run**. The control sits where
the breadcrumbs sit on a regular page, reusing
`--color-bg-surface` and the sidebar's pill rounding
(`--radius-full`).

A run-in-progress sets a small dot on the **Run** tab using
`--color-info-icon` (running) / `--color-success-icon` (done) /
`--color-error-icon` (error). A sticky one-line status pinned
to the **Build** tab keeps the run visible while the user
edits the next prompt.

### Embed mode

Single column, flows with the document. Maximum
`max-width: 100%` — never escapes its 65 ch parent, never
adds horizontal scroll to the host page. Internal horizontal
overflow (long block bodies, long preview lines) is owned by
the inner scroll container, not the document.

## Backend

The chat surface is a self-contained feature folder under
`server/chat/`. Mount, dependencies and gates mirror the patterns
already used by `documents.ts`.

**Module layout:**

| File | Responsibility |
| --- | --- |
| `chat-router.ts` | Express router, mounts `/api/chat/*`. |
| `session-manager.ts` | `Map<sessionId, ChatSession>`; spawn, track pid, status, EventEmitter. |
| `claude-runner.ts` | Builds argv from the client request (assembled prompt, allowedTools, mode); spawns `claude`; pipes stdout JSONL. |
| `cwd-allowlist.ts` | Loads `--chat-root` flags; realpath-resolves on every check. |
| `ask-server/index.ts` | The `grove-ask` MCP server (separate Node entry, spawned by `claude`). |
| `chat-csrf.ts` | Reuses `csrfOrigin` from `edits-middleware.ts`. |

**HTTP surface.** All `POST` endpoints go through the same gate
order Grove uses for writes: `requireChat(allowChat)` → `csrfOrigin`
→ a route-local JSON body parser with an explicit limit → handler.
There is deliberately no app-level `express.json()`. When
`--allow-chat` is absent, `requireChat` returns 404 (not 403) so
the surface is invisible — see the security section.

| Route | Method | Notes |
| --- | --- | --- |
| `/api/chat/sessions` | POST | `{ prompt, cwd, mode, allowedTools, disallowedTools?, systemPromptAddendum? }` → `{ sessionId }`. Validates `mode ∈ {default, acceptEdits, plan, bypassPermissions}`, `cwd ∈ allowlist`, `allowedTools` is a string array. Body cap 256 KB. |
| `/api/chat/sessions/:id/stream` | GET | SSE. Replays buffered events since `Last-Event-ID`, then streams live. Emits synthetic `question` and `status` events alongside the verbatim stream-JSON `data:` lines. |
| `/api/chat/sessions/:id/answer` | POST | `{ questionId, answer }`. Resolves a pending `ask_user`. 100 KB body cap. |
| `/api/chat/sessions/:id/abort` | POST | SIGINT → SIGTERM (after 2 s) → SIGKILL (after 5 s). Empty body. |
| `/api/chat/sessions` | GET | List recent sessions. Merges the in-memory map with `~/.cache/grove-chat/*.jsonl` so completed sessions survive a server restart. |
| `/api/chat/sessions/:id/log` | GET | Replay a finished session: reads the JSONL log file and streams it as SSE in the same shape as `/stream`. `question` events render as resolved historical entries. 404 if no log exists. |
| `/api/chat/cwds` | GET | Allowlisted cwd roots. |

**CLI flags** added to `server/bin/file-viewer.ts`:

```
--allow-chat                  enable /chat and /api/chat/*
--chat-root <path>            repeatable; an allowlisted cwd root
--chat-default-cwd <path>     pre-selected cwd in the UI (must be allowlisted)
```

**Resource limits** keep a runaway agent from quietly eating
memory or money: at most four concurrent running sessions (overflow
gets 429), 30-minute wall clock per session (a `status:timeout`
event is emitted and the child is SIGTERM'd), 50 MB of stdout
buffered per session in memory.

**Logs are durable.** Every session writes its full stream-JSON
output to `~/.cache/grove-chat/<sessionId>.jsonl` line-by-line as
events arrive — not just on overflow. The cache directory parallels
`~/.cache/claude-last.jsonl`, the file `_claude_run` already
writes. Each line is one stream-JSON event plus a leading
`{"_grove":"status",…}` frame for synthetic lifecycle events
(`spawned`, `aborted`, `timeout`, `done`, `error`) so a replay can
faithfully reconstruct the run-header status. A small sidecar JSON
(`<sessionId>.meta.json`) holds `{ startedAt, endedAt?, role,
mode, cwd, status, exitCode? }` so the session list can render
without parsing JSONL. The cache directory is the source of truth
for `GET /api/chat/sessions`: an in-memory map merged with a
`fs.readdir` of `*.meta.json` at boot. No retention policy in v1
— files accumulate; the user prunes with `rm`. A retention knob is
listed under v2.

**No server-side preset registry.** The role on the client is the
single source of truth for `allowedTools`, the permission mode and
the system-prompt addendum. The server validates the shape of the
request (mode is one of the four known values, `cwd` is in the
allowlist, `allowedTools` is a non-empty array of strings) and
forwards it to the `claude` argv. This is the same trust model
Grove already uses for the `--allow-edits` PUT route: a localhost,
single-user surface where the same person controls the browser and
the CLI flag, so an operator-set ceiling on top of a client-side
choice would buy nothing real and only complicate the UX.

### The `grove-ask` MCP server and the question modal

`grove-ask` is a small Node script in `server/chat/ask-server/`
launched as a stdio child by the `claude` CLI through the
`--mcp-config` mechanism. It exposes a single tool, `ask_user`,
whose input schema is intentionally a one-to-one mirror of the
built-in `AskUserQuestion` so the model can use it without any
prompt contortion. The whole point is that the agent's mental
model maps directly onto the tool: anything it would say to
`AskUserQuestion` it can say to `ask_user` unchanged.

```ts
// What the model sees as the tool input
type AskUserInput = {
  questions: Array<{               // 1–4 questions per call
    question: string;              // full prompt text
    header: string;                // ≤12 chars, rendered as a chip
    multiSelect: boolean;          // false → radios; true → checkboxes
    options: Array<{               // 2–4 options
      label: string;               // 1–5 words
      description: string;         // one sentence of context
      preview?: string;            // markdown; rendered in monospace box
    }>;
  }>;
};

// What the tool returns to the model
type AskUserOutput = {
  answers: Record<string, string | string[]>;      // keyed by question text;
                                                   // string[] when multiSelect
  cancelled?: boolean;                             // user closed without submitting
};
```

The MCP server is registered through `--mcp-config` regardless of
the role's tool set; the role's `allowedTools` list must include
`mcp__grove-ask__ask_user` whenever the model is expected to ask
clarifying questions (the seed-set roles all do). On startup the
MCP child reads the per-session socket path and session id from
env and connects. The wire format is JSONL:

```
{"kind":"register","sessionId":"…"}
{"kind":"question","id":"q-1","payload":{…AskUserInput…}}
{"kind":"answer","id":"q-1","result":{…AskUserOutput…}}
```

Express owns the socket, surfaces `question` frames to the SSE
stream as `event: question`, and routes the user's reply on
`POST /answer` back through the socket as an `answer` frame. The
MCP server then resolves the tool call, the agent continues, the
next stream-JSON event flows back to the browser. There is no
shared state in memory beyond the in-flight question id, and the
MCP server enforces *one outstanding question per session* — a
second call from the agent before the first resolves is queued
and dispatched in arrival order. (In practice the agent does not
do this; the queue exists so it can't deadlock if it ever does.)

#### The modal

When a `question` SSE frame arrives, the run view opens a
**popup**, not a sidebar. It owns focus, dims and disables the
event list behind it, and traps tab. Inside it:

- **Header** — `n questions` chip · session id · close (×).
- **Body** — a vertical stack of question cards, one per question
  in the call. Each card shows:
  - the question text rendered through Grove's existing `doclang`
    pipeline so backticks, links, lists work;
  - the chip header on the right edge of the card title;
  - the option list — radios for `multiSelect: false`, checkboxes
    for `multiSelect: true`;
  - a **"Type something"** row at the bottom of every option list,
    *always present, never sent to the model*. For single-select
    it acts as one more radio whose answer is the textarea
    contents. For multi-select it acts as one more checkbox; when
    checked, the textarea contents are appended to the answer
    array as an extra string. The model never sees this option
    in its tool schema; it is purely a frontend escape hatch so
    the user is never trapped by the model's option set.
  - a **preview pane** to the right of the card whenever any
    option in that card carries a `preview` field. It updates on
    option focus or hover. Previews coexist with multi-select —
    the pane shows whichever option last received focus. (The
    built-in `AskUserQuestion` is single-select-only for
    previews; we lift that restriction.)
- **Footer** — primary "Submit all" (disabled until every
  question has a selection or a non-empty "Type something"
  textarea); secondary "Skip & abort run" link.

**Preview rendering** accepts three forms inside the markdown:

1. Plain text / ASCII mockups (monospace, like the built-in).
2. Fenced code blocks — syntax highlighted via the existing
   `doclang` renderer.
3. Image references via `![alt](_content/path)` — resolved
   through Grove's static mount, so the agent can paste a path
   to a screenshot or generated SVG that lives in the docs
   folder. **External URLs are stripped** — previews can't load
   off-origin assets, matching the existing iframe-sandbox
   posture for HTML previews.

**Keyboard.** `1`–`4` focus the option in that slot, `Space`
toggles a checkbox / picks a radio, `Enter` submits when the form
is valid, `Esc` opens the close confirmation. `T` focuses the
"Type something" textarea. Tab order goes top-to-bottom through
the card stack.

**Recall.** If the same question text comes back inside one
session, the previous answer pre-fills (radios pre-checked,
"Type something" textarea pre-filled). Cheap quality-of-life win
for iterative runs.

#### Visual styling

Reuses `frontend/src/app/shared/modal/` for the frame, focus
trap, and backdrop. The body and footer are bespoke. All values
are tokens — no hex.

```
┌── Modal frame ──────────────────────────────────────────────┐
│ [3 questions]  session id 4f2a…       [×]                   │  ← header
├──────────────────────────────────────────────────────────────┤
│ ┌─ Card 1 ───────────────────────────────────┐ ┌─ Preview ─┐│
│ │ ⌗ split   How should we split the PRs?     │ │           ││
│ │ ────────────────────────────────────────── │ │ (markdown)││
│ │  ○ One PR with all changes                 │ │           ││
│ │    A single review thread; easier to land  │ │           ││
│ │  ● Two stacked PRs                         │ │           ││
│ │    Refactor first, then feature on top     │ │           ││
│ │  ○ Three PRs, one per concern              │ │           ││
│ │ ────────────────────────────────────────── │ │           ││
│ │  Type something:                           │ │           ││
│ │ ┌────────────────────────────────────────┐ │ │           ││
│ │ │                                        │ │ │           ││
│ │ └────────────────────────────────────────┘ │ │           ││
│ └────────────────────────────────────────────┘ └───────────┘│
│ ┌─ Card 2 ───────────────────────────────────┐              │
│ │ …                                          │              │
│ └────────────────────────────────────────────┘              │
├──────────────────────────────────────────────────────────────┤
│              Skip & abort run            [ Submit all ▸ ]    │  ← footer
└──────────────────────────────────────────────────────────────┘
```

| Region | Token / pattern |
|---|---|
| Modal frame | reuses `shared/modal/`: `--color-bg-elevated`, `--shadow-lg`, `--color-bg-backdrop` overlay, `--radius-lg` |
| Modal width | `min(960px, 100% - var(--space-8))` (wider than a generic modal because of the preview pane) |
| Padding | `var(--space-6)` |
| Header | `var(--space-3) var(--space-6)`, 1 px bottom border in `--color-border-default` |
| `n questions` chip | `--font-size-xs`, `--font-weight-semibold`, `--color-bg-active-item`, `--color-text-link`, `--radius-full`, `var(--space-1) var(--space-3)` |
| Session id | `--font-size-xs`, `--font-mono`, `--color-text-muted` |
| Close (×) | ghost icon button, `--color-text-secondary`, `--color-text-primary` on hover |
| Card stack | vertical flex, `gap: var(--space-4)` (16 px) |
| Card | `--color-bg-surface` if multiple cards; flat (no card) if single card. 1 px `--color-border-default`, `--radius-lg`, `var(--space-4)` padding |
| Card title (question text) | `--font-size-base`, `--color-text-primary`, rendered through `doclang` |
| Card header chip (≤ 12 chars) | right-aligned, `--font-size-xs`, `--color-text-secondary`, `--color-bg-inset`, `--font-mono`, `--radius-md`, `var(--space-1) var(--space-2)` |
| Option row | full-width button-shaped: `--color-bg-surface`, 1 px `--color-border-default`, `--radius-md`, `var(--space-3) var(--space-4)`, `var(--space-2)` between rows; selected = 1 px `--color-border-focus` border + `--color-bg-active-item` background |
| Option marker (radio) | hollow `1em` circle in `--color-border-default`; selected = filled `--color-border-focus` |
| Option marker (checkbox) | square in `--color-border-default`; selected = filled `--color-border-focus` with `bi-check` glyph in `--color-text-on-emphasis` |
| Option label | `--font-size-base`, `--color-text-primary`, `--font-weight-medium` |
| Option description | second line, `--font-size-sm`, `--color-text-secondary` |
| Option keyboard hint | `1`–`4` digit shown right-aligned in the option row when modal is focused: `--font-size-xs`, `--font-mono`, `--color-text-muted`, `--color-bg-inset` chip |
| Section divider inside card | 1 px line in `--color-border-muted`, `var(--space-3)` margin |
| "Type something" label | `--font-size-sm`, `--font-weight-medium`, `--color-text-secondary` |
| "Type something" textarea | `--color-bg-inset` background, `--font-mono`, `--font-size-sm`, 3 rows min, autoresize, 1 px `--color-border-default`, `--radius-md`, focus → `--color-border-focus` |
| Preview pane | side-by-side with the card on viewports ≥ 720 px; stacked below on narrower; `--color-bg-inset` background, `--font-mono`, `--font-size-sm`, 1 px `--color-border-muted`, `--radius-md`, `var(--space-4)` padding, `max-height: 24em` with internal scroll |
| Preview pane image | inherits `_content/` mount rules; `max-width: 100%`, `border-radius: --radius-md`, 1 px `--color-border-default` |
| Footer | `var(--space-3) var(--space-6)`, 1 px top border in `--color-border-default`, flex justify-between |
| "Skip & abort run" | text link in `--color-text-secondary`, hover → `--color-error-text` |
| "Submit all" button | primary: `--color-bg-emphasis`, `--color-text-on-emphasis`, `--radius-md`, `var(--space-2) var(--space-4)`. Disabled when any card has no answer (opacity 0.5, `cursor: not-allowed`) |
| Recall pre-fill indicator | small `bi-arrow-counterclockwise` icon next to the option label, `--color-text-muted`, native `title="Pre-filled from earlier in this session"` |

Multi-question stacks have a sticky-bottom progress hint —
"`Card 2 of 3`" in `--font-size-xs`, `--color-text-muted`,
`--font-mono` — visible while scrolling between cards. Single-
question modals omit it.

The preview pane lives *outside* the question card on desktop
(side-by-side, `1fr 1fr` grid) so the option list doesn't
re-flow when previews appear. On viewports below 720 px the
pane drops below the card list and gains
`scroll-margin-top: var(--space-4)` so a focus shift to a new
option scrolls it into view cleanly.

#### Wire flow end-to-end

```
agent → claude → mcp__grove-ask__ask_user(input)
   stdio JSONL on per-session unix socket:
   →  {kind:"question", id, payload: AskUserInput, ts}

Express buffers the frame, emits SSE:
   event: question
   data:  {id, payload: AskUserInput}

browser opens modal. On submit:
   POST /api/chat/sessions/:id/answer
   body: {questionId: id, answer: AskUserOutput}

Express writes back over the socket:
   →  {kind:"answer", id, result: AskUserOutput}

MCP server returns the tool result; the agent receives a clean
answer string (or string[] for multi-select). For "Type
something" picks, the typed text *is* the answer string — the
model has no idea the option came from a free-text input.
```

#### Edge cases

1. **User closes the tab while a question is pending.** The MCP
   tool call does not time out — the agent waits. When the user
   reopens `/chat`, SSE replay-from-`Last-Event-ID` re-emits the
   pending `question` event and the modal opens again.
2. **User clicks "Skip & abort run."** Express sends
   `{kind:"answer", id, result:{cancelled:true}}` then triggers
   the same SIGINT chain as `/abort`. The agent gets a tool
   error; the run ends.
3. **`/abort` hits while a question is open.** The session
   manager resolves the pending question with
   `{cancelled:true}` first, then runs the standard abort chain.
   The modal closes itself when it sees the matching `status`
   event.
4. **Replay mode.** The modal does not open. Each historical
   question becomes a static `event-question.component.ts` card
   inline in the event list, showing the questions, the options,
   the user's pick (or typed text), and a `cancelled` badge if
   they bailed. This is just one more peer of `event-tool` /
   `event-text`. Visual styling for the historical card is in
   [Inline question card](#inline-question-card-replay-and-chat-history-embeds).

#### Deliberately deferred

A few things look tempting and aren't worth v1 complexity:

- A file-picker option type — overlaps with context blocks; the
  agent should ask about *content*, not paths.
- Form-style multi-field inputs (one card with several text
  fields) — diverges from `AskUserQuestion` and confuses the
  model.
- Server-side validation hooks for answers — opens a debugging
  hole. If the agent gets a useless answer it can re-ask.

## Frontend

The chat surface is a feature folder under
`frontend/src/app/features/chat/`. It follows the same conventions
as the rest of the Angular SPA: standalone components, OnPush
change detection, signals for state, and reuse of Grove's existing
`doclang` markdown pipeline for rendering assistant text. Storage
for user-defined roles, blocks and drafts is `localStorage`-only;
built-ins live in TypeScript and ship with the SPA.

The folder structure is split deliberately so a `chat-history`
embed (or a route-mode replay view) can render without dragging
in any prompt-builder code, and a `chat-prompt` embed can render
without dragging in any run-view code.

```
features/chat/
  shared-atoms/                          ← used by both halves
    status-badge.component.{ts,html,scss}
    cost-line.component.{ts,html,scss}
    role-label.component.{ts,html,scss}     read-only role/mode/cwd display
  prompt-atoms/                          ← prompt builder only
    block-chip.component.{ts,html,scss}
    freeform-block.component.{ts,html,scss}
    context-block.component.{ts,html,scss}
    drop-indicator.component.{ts,html,scss}
    role-bar.component.{ts,html,scss}       interactive role/mode/cwd
    run-button.component.{ts,html,scss}
    prompt-preview.component.{ts,html,scss}
  run-atoms/                             ← run / event log only
    run-header.component.{ts,html,scss}
    event-list.component.{ts,html,scss}
    event-tool.component.{ts,html,scss}     frozen tool card (mirrors claude-pretty)
    event-text.component.{ts,html,scss}     assistant streaming markdown
    event-thinking.component.{ts,html,scss} collapsed-by-default dim italic
    event-result.component.{ts,html,scss}   final summary line
    event-question.component.{ts,html,scss} historical card (replay + chat-history embed)
    question-modal.component.{ts,html,scss} live popup; multi-question stack; previews; Type-something row
  prompt-builder/                        ← shell, no atom rules
    prompt-builder.component.{ts,html,scss}
    role-selector.component.{ts,html,scss}  dropdown w/ inline create/edit/delete
    preset-palette.component.{ts,html,scss} drag source — colored block library
    prompt-canvas.component.{ts,html,scss}  drag target — single ordered list
    cwd-picker.component.{ts,html,scss}     select from /api/chat/cwds
    mode-picker.component.{ts,html,scss}    advanced override
    tools-editor.component.{ts,html,scss}   advanced override
  run-view/                              ← shell, no atom rules
    run-view.component.{ts,html,scss}       SSE subscription, abort button; honours `replay` flag
  session-list/
    session-list.component.{ts,html,scss}   sessions sorted by startedAt desc; status, elapsed, role, cwd
  spec-renderer/                         ← embed entry points
    chat-prompt-spec.component.{ts,html,scss}    imports prompt-atoms/* only
    chat-history-spec.component.{ts,html,scss}   imports run-atoms/* only
    chat-spec.component.{ts,html,scss}           composes the two specs above
  state/
    roles.store.ts                       localStorage-backed signal store
    blocks.store.ts                      localStorage-backed signal store
    drafts.store.ts                      per-cwd autosaved drafts
  chat-shell.component.{ts,html,scss}    route entry, composes session-list +
                                          prompt-builder + run-view
```

`shared-atoms`, `prompt-atoms` and `run-atoms` `.scss` files
only read tokens — never primitive hex, never the layout-shell
selectors above them. Shells (`prompt-builder`, `run-view`,
`session-list`, `chat-prompt-spec`, `chat-history-spec`,
`chat-spec`, `chat-shell`) wire layout but never restyle atoms.

A small static check at
`scripts/check-chat-atom-isolation.mjs` verifies the import
isolation (mirroring the spirit of
`scripts/check-sandbox-invariant.mjs`).

A single `chat.service.ts` under `core/services/` exposes the API:

```ts
startSession(req: StartChatRequest): Promise<{ sessionId: string }>;
streamSession(id: string): Observable<ChatEvent>;   // EventSource w/ Last-Event-ID
abortSession(id: string): Promise<void>;
answer(id: string, qid: string, value: AnswerPayload): Promise<void>;
listSessions(): Promise<ChatSessionSummary[]>;
replaySession(id: string): Observable<ChatEvent>;   // EventSource against /log
listCwds(): Promise<string[]>;
```

## Tokens — what to introduce

These are the only additions the chat surface needs. They follow
Grove's "semantic tokens, never primitives in components" rule
([docs/design/styleguide.md](docs/design/styleguide.md)). All
existing semantic tokens (`--color-bg-surface`, `--space-*`,
`--radius-*`, `--font-size-*`, `--shadow-*`, `--duration-*`,
`--color-{success,warning,error,info}-*`, etc.) are reused as-is.

### Block category palette

A six-category set, declared in a new file
`styles/themes/_chat-categories.scss` and imported alongside the
existing palette files. Defined once at `:root` and once at
`:root[data-mode="dark"]`, **palette-agnostic** (a behavior chip
looks the same in Grove, Classic Blue, and Saffron — category
recognizability beats theming the categorization).

| Category | Maps to primitive | Light bg / border / text | Dark bg / border / text |
|---|---|---|---|
| `behavior` (cyan)  | `--teal-*` | `--teal-50` / `--teal-200` / `--teal-700` | `rgba(45,212,191,0.12)` / `--teal-800` / `--teal-300` |
| `output` (violet)  | `--violet-*` | `--violet-50` / `--violet-200` / `--violet-700` | `rgba(167,139,250,0.12)` / `--violet-800` / `--violet-300` |
| `scope` (amber)    | `--amber-*` | `--amber-50` / `--amber-200` / `--amber-700` | `rgba(251,191,36,0.12)` / `--amber-800` / `--amber-300` |
| `style` (rose)     | `--rose-*` | `--rose-50` / `--rose-200` / `--rose-700` | `rgba(251,113,133,0.12)` / `--rose-800` / `--rose-300` |
| `safety` (red)     | reuse `--color-error-*` | reuse `--color-error-bg` / `-border` / `-text` | reuse `--color-error-*` dark |
| `context` (slate)  | `--slate-*` | `--slate-50` / `--slate-200` / `--slate-700` | `rgba(148,163,184,0.12)` / `--slate-800` / `--slate-300` |

`safety` reusing `--color-error-*` is deliberate: a "no
destructive shell" chip should look as alarming as a real error
callout, and reusing the status palette guarantees it.

**The "(cyan)" → teal mapping** for `behavior`: Grove has no
cyan primitive scale, and adding one for a single category use
would bloat the token surface. `--teal-*` (already present for
the Cove theme) sits at ~175° and reads as cyan-family. The
designer-facing label stays "cyan"; the implementation token is
teal. A future PR adding a real `--cyan-*` scale could swap one
line.

The contract for adding a category: add a row to this table,
add light + dark values, add a contrast-checker entry. No
component CSS changes.

### Free-form, drop-zone and run-status tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-freeform-bg` | `--color-bg-surface` | `--color-bg-surface` | Same as a card |
| `--color-freeform-border` | `--color-border-muted` | `--color-border-muted` | Quiet |
| `--color-freeform-text` | `--color-text-primary` | `--color-text-primary` | Reads as prose |
| `--color-dropzone-bg` | `rgba(<focus>, 0.06)` per theme | `rgba(<focus>, 0.10)` per theme | Tinted with `--color-border-focus` |
| `--color-dropzone-border` | `--color-border-focus` | `--color-border-focus` | Dashed when idle, solid when active |

`--color-dropzone-*` is theme-tinted (it follows the focus-ring
color) so a drop zone in Saffron looks amber while one in Grove
looks emerald. That matches the drop-zone-as-focus metaphor —
drop is "where the cursor is going to land".

### Placement in the file tree

```
frontend/src/styles/
  _tokens.scss                      ← unchanged primitives
  themes/_grove.scss                ← existing semantic tokens
  themes/_classic-blue.scss         ← ditto (and the other five themes)
  themes/_chat-categories.scss      ← NEW: category + freeform (palette-agnostic)
  themes/_chat-dropzone.scss        ← NEW: per-theme dropzone tint
```

Two files because category tokens are palette-agnostic (declared
once) and dropzone tokens are palette-specific (declared per
theme × mode). Keeping them separate matches the existing rule
"theme files only contain values that vary by theme".

## The prompt playground

The playground is the *prompt assembly tool*. It produces a single
deterministic string, shown in a collapsible monospace preview pane
and sent verbatim as the `prompt` field of `POST /api/chat/sessions`.
Nothing the playground renders to the user — labels, colors, block
boundaries — appears in the assembled output. Only the bodies do.

```
┌─ Role ────────────────────────────────────────────────────────┐
│ [ /everything-claude-code:plan ▾ ]   [+ new role] [edit] […]  │
└───────────────────────────────────────────────────────────────┘
┌─ Preset palette ──────────────────────────────────────────────┐
│ [behavior:ask-questions] [behavior:no-assumptions]            │
│ [output:design-doc]      [output:single-commit]               │
│ [scope:single-file]      [scope:respect-feature-folder]       │
│ [style:match-existing]   [style:no-comments]                  │
│ [safety:no-destructive-shell] [safety:no-network]             │
│ [context:read-claudemd]  [context:read-editor-design]   [+]   │
└───────────────────────────────────────────────────────────────┘
┌─ Prompt canvas (drop zone, ordered) ──────────────────────────┐
│ ⠿ [behavior:ask-questions]                                    │
│ ⠿ [output:design-doc]                                         │
│ ⠿ ───── free-form ─────                                       │
│   I want to add a chat surface to Grove. Look at editor-      │
│   design.md for the existing patterns first.                  │
│ ⠿ [📄 design-prompting.md] context block                      │
└───────────────────────────────────────────────────────────────┘
   Plan · plan mode · ~/projects/file-viewer   [ ⚙ ]   [ Run ]
```

### Roles

A role is the single place where a run's *shape* is decided. It
captures the *kind* of run (planning, code review, security
review, implement, free-form) and bundles together everything
that varies with that kind: the prompt prefix, the permission
mode, and the `allowedTools` list. Choosing a role pre-populates
all three; the user gets a one-click experience by default and
falls through to an advanced override panel only when they need to
deviate.

A role is stored as

```ts
type Role = {
  id: string;
  label: string;
  prefix: string;                       // prepended to assembled prompt
  mode: PermissionMode;                 // default | acceptEdits | plan | bypassPermissions
  allowedTools: string[];               // matches claude --allowedTools
  disallowedTools?: string[];           // forwarded to --disallowedTools
  systemPromptAddendum?: string;        // forwarded to --append-system-prompt
  description?: string;
  builtin: boolean;
};
```

Built-ins ship in `features/chat/state/roles.builtin.ts`; user
roles live in `localStorage` under `grove.chat.roles`. Built-ins
are read-only but cloneable via "Duplicate". A "Save current as
role…" affordance turns the current canvas plus its mode and tools
into a new user role.

The Mode and tool-list pickers below the canvas are *advanced
overrides* on top of the role's defaults: the mode dropdown
auto-fills from `role.mode` and the tools-editor (a chip multi-
select with the role's set pre-selected) auto-fills from
`role.allowedTools`. Both are sticky-after-touch — once the user
has manually changed either, switching role does not overwrite
their choice. The collapsed run-summary line shows
`<role label> · <mode> · <cwd>` so the user sees the combination
they are about to launch without having to mentally diff three
dropdowns.

### Blocks and the canvas

The canvas is one ordered list. Every entry is independently
draggable, reorderable and removable. There is no separate "body"
area — what would be the body in a textarea is just one or more
*free-form* blocks in the canvas, mixed in with preset blocks and
context blocks.

A **preset block** is a colored chip with a label and a static
text body. The body is plain text, no `{{slots}}`, no templating —
the assembled prompt is supposed to be obvious. Each placed block
on the canvas keeps its own editable copy of the body
(`PlacedBlock = { instanceId, sourceId, label, color, body }`).
Inline edits change the placed instance only; the source block in
the palette is unchanged. For user-owned blocks an explicit
"Save edits to source block" button promotes a placed edit back
to the palette; for built-ins that button is disabled but
"Duplicate as user block" is available.

A **free-form block** is a neutral-grey, label-less text block.
The user may have any number of them. They split automatically:
typing two consecutive newlines (or pasting text containing them)
collapses the run of blank lines and creates a new free-form
block in the canvas immediately below the caret. The two halves
are then independently movable. The inverse — joining two
adjacent free-form blocks — happens when the user backspaces at
position 0 of the lower one. This makes the canvas behave like a
fluid prose surface for free-form thought while still preserving
block-level reorderability.

A **context block** is a specialised slate-colored block whose
body is generated from a path. Clicking the palette's "📄 Context"
entry opens a file picker rooted in the currently selected cwd
(reusing Grove's existing document tree), constrained by the same
`ensureInside` containment that `path-sandbox.ts` provides. The
chosen file or folder becomes a context block whose label is the
relative path and whose body is a templated sentence such as

```
Before starting, read `frontend/src/app/features/editor/editor.component.ts`.
```

The path is editable in place (so a single file can be turned
into a glob), and the sentence template can be customized in the
block's settings. The block is reorderable and removable like any
other.

Categories are how the palette is grouped and colored. The seed
set names six of them (`behavior`, `output`, `scope`, `style`,
`safety`, `context`); colors are design tokens defined in
[Tokens — what to introduce](#tokens--what-to-introduce). New user
blocks pick a category from this list, and the user can add new
ones if they really want to.

#### Chip anatomy

The chip is the load-bearing primitive. It must work in five
shapes: palette draggable, canvas placed (editable), canvas
placed (read-only), free-form block (no label), context block
(with file icon). All five share a single SCSS partial and a
single component class.

```
┌── handle ────── label ─── body ─────── actions ──┐
│ ⠿  behavior   ask-questions     ✎  ⋯              │
└──────────────────────────────────────────────────┘
```

| Slot | Element | Token |
|---|---|---|
| Handle | `bi-grip-vertical` icon button | `--color-text-muted` rest, `--color-text-secondary` hover, `cursor: grab` (`grabbing` while dragging) |
| Category label | `<span class="cat">` | `--color-cat-<x>-text`, `--font-size-xs`, `--font-weight-semibold`, uppercase, `letter-spacing: 0.05em` |
| Body | inline-edit text | `--color-text-primary`, `--font-size-sm` (preset) or `--font-size-base` (free-form) |
| Edit affordance | `bi-pencil` toggle | only shown for placed instances |
| Overflow | `bi-three-dots` menu | duplicate / delete / save-to-source |

#### Shape and color

The chip is **not** a pill. It's a **bar** with a 4 px-wide left
edge in the category color. Background is a flat 8 % tint of the
same color in light mode and 14 % in dark mode. This keeps six
chips on screen distinguishable without turning the canvas into a
Christmas tree.

```scss
.chip {
  display: grid;
  grid-template-columns: auto auto 1fr auto;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-2) var(--space-3);
  background: var(--color-cat-bg);
  border: 1px solid var(--color-cat-border);
  border-left: 4px solid var(--color-cat-text);  /* the bar */
  border-radius: var(--radius-md);
  font-size: var(--font-size-sm);
}
```

Free-form blocks use the separate `--color-freeform-*` group
(neutral grey) and **no left bar** — visually they read as
prose, not a categorized chip.

#### States

| State | Treatment |
|---|---|
| Rest | as above |
| Hover (palette) | shadow `--shadow-xs`, no background change |
| Dragging | opacity 0.6, cursor `grabbing`, `box-shadow: --shadow-md`, no other transitions during drag |
| Hovered while drag is in flight (canvas reorder target) | drop-indicator line above or below the chip (see [Drag and drop](#drag-and-drop)) |
| Placed editable | normal |
| Placed read-only (embed) | handle hidden, actions hidden, body has `cursor: default`, full opacity |
| Focused (keyboard) | 2 px outline in `--color-border-focus`, 2 px offset (matches Grove's `*:focus-visible`) |
| Disabled | opacity 0.5 |

#### Sizing

Chips share line height `1.4` regardless of body length. A chip
with a single-line body lays out as one row at
`min-height: calc(var(--space-2) * 2 + 1.4em)` (≈ 32 px).
Multi-line bodies grow vertically.

The drag handle is a fixed `1.5rem × 1.5rem` button — large
enough for touch (44 px is the WCAG target, but inside a desktop
tool 24 px hit-target with surrounding padding meets WCAG SC
2.5.5).

#### The free-form-split visual

When the user types `\n\n+`, the splitter creates a new block.
The visual must telegraph the split clearly:

- The newly-created block fades in for `--duration-normal`
  (skipped under reduced motion).
- A 2 px line in `--color-border-default` briefly flashes
  between the two halves and fades out — same color as the
  `<hr>` rule. Under reduced motion: no flash, the gap just
  appears.

#### Canvas container

A vertical flex of placed-blocks with `gap: var(--space-2)`
(8 px). Background `--color-bg-inset` (the same recess used for
code blocks) so the canvas reads as a "well" the chips sit *in*,
not a "card" they sit *on*. Border 1 px `--color-border-default`,
radius `--radius-lg`, padding `var(--space-3)` (12 px). Min-height
= 8 lines so the empty state isn't a flash of nothing.

#### Empty state

When the canvas has zero placed blocks, render the standard
`.empty-state` (already exists in `styles/_components.scss`) with
the copy

> Drag a block from the palette, or start typing to add a
> free-form block.

A click anywhere in the empty canvas focuses a hidden
`<textarea>` so the user can start typing immediately — the
free-form-split logic kicks in on the first `\n\n` and a real
free-form block replaces the textarea.

### Drag and drop

Drag and drop uses native HTML5 (`draggable`,
`dragstart`/`dragover`/`drop`). No external library. The palette
and the canvas implement two `dnd-zone` directives that share a
custom MIME type `application/x-grove-block`. Reorder within the
canvas works the same way: a placed chip is itself a drag source
that targets the canvas. For accessibility every placed chip
exposes ↑/↓ buttons and a remove button so the canvas stays fully
usable from the keyboard.

#### Drop indicator

While a drag is in flight, hovering between two existing blocks
shows a 2 px horizontal line in `--color-border-focus` spanning
the canvas's content width, vertically centred in the gap. The
line slides between gaps using `transform: translateY()` so the
indicator feels physical. Under reduced motion: no transform, the
line jumps. The indicator carries
`role="separator" aria-label="drop here"` for screen readers.

The empty canvas's drop zone uses the
`--color-dropzone-{bg,border}` tokens — dashed border at idle,
solid + tinted background when a drag is hovering.

#### Keyboard alternative

Two paths exist on top of the basic ↑/↓ buttons mentioned above:

- **Reorder buttons.** Focus a chip; click ↑/↓; the chip moves
  one position and focus follows it. The simple path for users
  who can't drag.
- **Keyboard-driven drag.** Focus the handle, press `Space` to
  "lift", `↑/↓` to reorder, `Space` to drop, `Escape` to cancel.
  Mirrors GitHub's project-board pattern. The handle's
  `aria-grabbed` toggles, and the chip animates with a
  `--shadow-md` lift while held.

#### Read-only mode (embed)

`<grove-chat-canvas readonly>`:

- `cursor: default` everywhere
- handles `display: none`
- edit affordances `display: none`
- chip backgrounds unchanged (still recognizable as chips)
- canvas border unchanged

The chips still pass focus on Tab so a screen-reader user can
hear each block in order, but pressing `Space` does nothing and
the keyboard reorder verbs are not exposed.

### Built-in roles and blocks (the seed set)

The playground ships with an opinionated baseline so it is useful
on first run. These constants live in
`features/chat/state/roles.builtin.ts` and `blocks.builtin.ts`.

**Roles**

All seed roles include `mcp__grove-ask__ask_user` in their
`allowedTools` so the agent can ask clarifying questions through
the question modal. `AskUserQuestion` is always pushed to
`disallowedTools` at spawn time regardless of what the role says,
so the model is forced through the MCP tool.

| Label | Prefix | Mode | allowedTools |
| --- | --- | --- | --- |
| Plan | `/everything-claude-code:plan` | `plan` | `Read, Grep, Glob, WebFetch, WebSearch, mcp__grove-ask__ask_user` |
| Code review (local) | `/everything-claude-code:code-review` | `default` | same as Plan |
| Security review | `/security-review` | `default` | same as Plan |
| Implement (TDD) | *(empty)* | `acceptEdits` | Plan set + `Edit, Write, Bash(git:*), Bash(npm test:*), Bash(npm run build:*)` |
| Implement (broad) | *(empty)* | `acceptEdits` | Implement (TDD) set + `Bash, MultiEdit` |
| Free-form | *(empty)* | `default` | Implement (TDD) set |

Deliberately absent from the seed set: any role whose mode is
`bypassPermissions`. Users who want bypass mode add it as a user
role themselves; the trust ratchet stays on the user's side, the
same way `--allow-edits` is opt-in for the existing PUT route.

**Blocks** (label → body, grouped by category)

`behavior` (cyan)
- `ask-questions` — *Use the questions tool to clarify any
  ambiguity before producing an answer.*
- `no-assumptions` — *State assumptions explicitly; do not
  silently fill gaps.*

`output` (violet)
- `design-doc` — *Produce a markdown design document only. Do not
  implement.*
- `single-commit` — *Produce one focused commit; if the message
  needs "and", split it.*

`scope` (amber)
- `single-file` — *Limit changes to a single file. Reject scope
  creep.*
- `respect-feature-folder` — *Stay within the feature folder
  relevant to the task.*

`style` (rose)
- `match-existing` — *Match existing patterns and conventions; do
  not introduce new dependencies.*
- `no-comments` — *Default to no comments. Only add a comment when
  the WHY is non-obvious.*

`safety` (red)
- `no-destructive-shell` — *Do not run destructive shell commands.
  Confirm before any rm/reset/force-push.*
- `no-network` — *Do not perform network calls (no curl, no fetch,
  no package installs).*

`context` (slate)
- `read-claudemd` — *Before starting, read `CLAUDE.md` for project
  conventions.*
- `read-editor-design` — *Before touching the editor, read
  `editor-design.md`.*

This baseline is small on purpose: it covers the most common
modifiers seen in real-world Grove sessions, leaves room for the
user to extend it without conflict, and is the source of truth
that the implementation translates into TypeScript.

### Assembled prompt

The assembled string is a deterministic top-to-bottom
concatenation. Only bodies appear:

```
<role.prefix>

<canvas item 1 body>

<canvas item 2 body>

…
```

A single blank line separates each contributing piece, regardless
of how many newlines the user typed at the boundary — the
free-form splitter has already collapsed runs of blank lines.
Empty role or empty canvas gracefully drops its separator. The
preview pane is collapsible and monospace; what it shows is what
gets sent.

### Drafts and import/export

The current canvas autosaves to `localStorage` per cwd, so
refreshing or switching tabs does not lose work. "Run" does not
clear the draft; "Clear" does. Export produces a JSON blob of
`{ roles, blocks, drafts }`; Import lets the user choose merge,
replace, or dry-run. The exported shape is the same as the
bundled defaults, so a future PR can promote a user's exported
set into the codebase.

### Cost and usage feedback

Cost and token usage are surfaced as a quiet, plain-text line in
the run header — for example
`$0.0123 · 12k in / 4k out · cache 8k` — updated as `result`
events arrive. Styling is `--font-mono`, `--font-size-xs`,
`--color-text-muted`. There is no toast, no warning toast, no
auto-abort in v1. The first time a soft cap surfaces it can be
added under the hood without changing the visible UI.

### Forms — pickers and editors

All pickers reuse Grove's existing form patterns
(`shared/help-dialog/` and `shared/shortcut-capture/` are good
references).

#### Role selector

A compact button that opens a popover. Closed:

```
[ /everything-claude-code:plan ▾ ]
```

Open: a list of roles grouped by `Built-in` / `Yours` with a
search input at the top, a `+ New role` row at the bottom, and
per-row hover actions (`Duplicate`, `Edit`, `Delete` — delete
and edit hidden for built-ins).

Popover styling matches `theme-switcher.component.scss`:
`--color-bg-elevated` background, `--shadow-lg`, `z-index: 50`,
click-outside + Escape dismissal.

#### Mode picker

Four-way segmented control:

```
[ default ][ acceptEdits ][ plan ][ bypass ]
```

Selected pill: `--color-bg-active-item`, `--color-text-link`,
medium weight. Unselected: transparent, `--color-text-secondary`.
The "bypass" option keeps the same visual treatment as the
others — the warning is the role's job, not the picker's.

`role.mode` pre-selects the segment but the user can override;
once they have, the pill picks up a tiny asterisk in
`--color-warning-icon` next to the label (override-applied
indicator).

#### Tools editor

A chip multi-select. Tools are listed in two rows:

- **Read-only tools** (`Read`, `Grep`, `Glob`, `WebFetch`, …)
- **Mutating tools** (`Edit`, `Write`, `Bash(*)`, …)

Selected = filled chip with check icon, using
`--color-bg-active-item`. Unselected = outlined chip with
`--color-border-default`. Same shape as the prompt-canvas chip
but smaller (`--font-size-xs`, no left bar, no body — just the
label).

#### cwd picker

Dropdown of allowlisted roots from `GET /api/chat/cwds`. The
selected cwd shows as a small `bi-folder-fill` icon plus the
basename, with the full path on hover (native `title`).

#### Run button

Primary action — only filled button on the page.

| Token | Value |
|---|---|
| Background | `--color-bg-emphasis` |
| Text | `--color-text-on-emphasis` |
| Padding | `var(--space-2) var(--space-4)` |
| Radius | `--radius-md` |
| Hover | `filter: brightness(0.9)` |
| Disabled | opacity 0.5, `cursor: not-allowed` |

Disabled when: prompt assembled length is 0, no cwd, or
`--allow-chat` is absent (the embed case shows a tooltip
explaining why).

## Run history and replay

Because every session's stream-JSON is written to disk as it
streams, the chat surface gains a thin session browser for free.
The route component opens onto a two-pane layout whose left rail
is `chat-shell`'s session list (newest first, with status, elapsed
time, role, cwd) and a "New run" button at the top. Clicking a
session opens it in the run view; if the session is still running
the view subscribes to `/stream` as usual, otherwise it subscribes
to `/log` and the view enters replay mode.

Replay mode is a single boolean flag on `run-view.component.ts`.
The behavioural differences are deliberately small so the
historical view feels identical to a live one wherever it can:

- The abort button is hidden (the run is over).
- The run-header cost line shows the final number from the
  recorded `result` event, not a live one.
- `question` events render as resolved historical cards with the
  user's answer inline; the question modal is suppressed.
- Re-subscribing replays from the start; there is no
  `Last-Event-ID`-style resume because the file is finite and
  cheap to re-read.

This deliberately covers only the post-mortem case. A polished
session browser with search, filtering, pinning, comparison, or
re-running with edits is parked for v2.

The `chat-history` markdown embed (v2) reuses *exactly* this
replay path — the only differences are the data source (a JSONL
string or wiki-relative path instead of an HTTP `/log`
endpoint) and the layout host (a markdown column instead of the
right pane). Not a separate code path, not a separate set of
atoms.

### Session-list rail

Each row in the rail is a single `<button>`:

| Slot | Token |
|---|---|
| Status dot | `--color-{info,success,error,warning}-icon` (running/done/error/aborted) |
| Role | `--font-size-sm`, `--font-weight-medium`, `--color-text-primary` |
| Started-at | `--font-size-xs`, `--font-mono`, `--color-text-muted` (relative — "3m ago") |
| Elapsed | `--font-size-xs`, `--font-mono`, `--color-text-secondary` |
| cwd basename | `--font-size-xs`, `--font-mono`, `--color-text-muted`, truncated mid-path |

Active row: `--color-bg-active-item` background,
`--color-text-link` text, 2 px left border in
`--color-border-focus` (matches Grove's existing sidebar active
state). "New run" button at the top is a primary-style row using
`--color-bg-emphasis` / `--color-text-on-emphasis`.

## Streaming and the on-the-wire event model

The SSE stream emits three kinds of frames:

- `data: <stream-json line>\n\n` — verbatim from the child stdout
  (`system`, `assistant`, `user`, `result` types). The frontend
  reducer treats these as authoritative.
- `event: question\ndata: {id, payload}\n\n` — synthetic, from the
  MCP bridge; surfaces an `ask_user` call to the question modal.
- `event: status\ndata: {state, exitCode?}\n\n` — synthetic
  lifecycle (`spawned`, `aborted`, `timeout`, `done`, `error`).

The frontend reducer maps these into a discriminated `RenderEvent`:
`{kind: "text" | "thinking" | "tool_use" | "tool_result" |
"result" | "question" | "status"}`. Tool results are matched by
`tool_use_id` and folded into the originating `tool_use` card so
each tool call ends up as a single frozen card with status,
elapsed time, summary line, and (for `Bash`/`Grep`/`Glob`/
`WebFetch`/`WebSearch`, plus any error) a snippet. This mirrors
exactly what `claude-pretty._render_card` does today; the goal is
that someone used to the terminal renderer can drop into the
browser view and recognise everything at a glance.

For replay (and `chat-history` embeds), the same reducer consumes
the JSONL file directly; the only difference is that `question`
events are resolved against the matching `answer` events at parse
time so the inline card can show "what the user chose" without UI
interaction.

## The run view

The run view is a virtual-scrolled column of `RenderEvent` cards.
Spacing between cards: `var(--space-3)` (12 px).

### Tool card anatomy

Mirrors `claude-pretty._render_card`. The terminal user should
recognise everything at a glance:

```
┌── icon ── name ── meta (elapsed) ──── status ──┐
│ ▶  Read   2.3s                         ✓ done  │
│ ─────────────────────────────────────────────  │
│ Read frontend/src/app/features/editor/         │
│ editor.component.ts (4.2 KB)                    │
└─────────────────────────────────────────────────┘
```

| Region | Token | Notes |
|---|---|---|
| Card bg | `--color-bg-surface` | |
| Card border | `--color-border-default` | |
| Radius | `--radius-lg` | |
| Padding | `var(--space-3) var(--space-4)` (12/16) | matches table cells |
| Icon | tool-specific (Read=`bi-file-text`, Bash=`bi-terminal`, …) | `--color-text-secondary` |
| Tool name | `--font-mono`, `--font-size-sm`, `--font-weight-medium` | |
| Meta (elapsed) | `--font-size-xs`, `--color-text-muted` | |
| Status badge | see below | right-aligned |
| Snippet | `--font-mono`, `--font-size-sm`, max-height 12 em with fade-out scroll | shown only for `Bash`, `Grep`, `Glob`, `WebFetch`, `WebSearch`, errors |

### Status badge mapping

| Status | Background | Border | Text/Icon |
|---|---|---|---|
| `pending` | `--color-info-bg` | `--color-info-border` | `--color-info-text` |
| `running` | `--color-info-bg` | `--color-info-border` | `--color-info-text` + spinner |
| `done` | `--color-success-bg` | `--color-success-border` | `--color-success-text` |
| `error` | `--color-error-bg` | `--color-error-border` | `--color-error-text` |
| `aborted` | `--color-warning-bg` | `--color-warning-border` | `--color-warning-text` |

Spinner: a 14×14 SVG ring rotating once per 800 ms; under reduced
motion it becomes a static three-dot ellipsis.

### Streaming text events

Markdown rendered through Grove's existing `doclang` pipeline.
The streaming caret is a 1 ch-wide `▍` glyph in
`--color-text-link`, blinking 1 s on / 1 s off.

```scss
.stream-caret {
  display: inline-block;
  width: 1ch;
  color: var(--color-text-link);
  animation: blink 2s steps(2, end) infinite;
}
@media (prefers-reduced-motion: reduce) {
  .stream-caret { animation: none; opacity: 1; }
}
```

Streaming text uses `aria-live="polite"` so screen readers
announce new content at a sane rate, not every token. Replay mode
renders the same atom but with no caret and no live region.

### Thinking events

Render as a `<details>`:

```html
<details class="event-thinking">
  <summary>Thinking · 3.1s</summary>
  <div class="body">…</div>
</details>
```

Closed by default. Body is italic, `--color-text-muted`,
`--font-size-sm`. The `<summary>` is the only interactive
surface; expand/collapse uses `--transition-normal` (150 ms) on
`max-height`. Reduced motion: no transition.

### Result event

The final `result` summary is a card identical to a tool card
except the icon is `bi-check-circle-fill` and the status badge is
omitted. Body shows the result text in body color plus a small
monospace cost line (`$0.0123 · 12k in / 4k out`) on the right.

### Aborted / timeout / error states

Each gets a dedicated terminal card at the end of the event list:

| Kind | Border | Background | Text |
|---|---|---|---|
| `aborted` | `--color-warning-border` | `--color-warning-bg` | "Run aborted by user." |
| `timeout` | `--color-warning-border` | `--color-warning-bg` | "Run hit the 30-minute wall clock and was terminated." |
| `error` | `--color-error-border` | `--color-error-bg` | error message + a "Show details" disclosure |

### Run header

A single horizontal row at the top of the run view:

```
[● running] [Plan] [plan mode] [~/projects/file-viewer]    12.4s   $0.0123 · 12k in / 4k out   [✕ Abort]
```

| Slot | Token |
|---|---|
| Status dot | `--color-{info,success,error,warning}-icon` |
| Role label | `--font-size-sm`, `--font-weight-medium`, `--color-text-secondary` |
| Mode pill | `--font-size-xs`, `--color-bg-active-item`, `--color-text-link` |
| cwd label | `--font-size-xs`, `--font-mono`, `--color-text-muted` |
| Elapsed timer | `--font-size-sm`, `--font-mono`, `--color-text-secondary` |
| Cost line | `--font-size-xs`, `--font-mono`, `--color-text-muted` |
| Abort button | red ghost button: `--color-error-text` text, transparent background, `--color-error-border` 1 px border, fills `--color-error-bg` on hover |

Mobile drops the cwd label and the cost line below the status
row; abort moves to a bottom-fixed bar inside the **Run** tab.
Replay mode and `chat-history` embed both omit the abort button.

## Inline question card (replay and chat-history embeds)

In replay mode and `chat-history` embeds the question modal is
suppressed and `event-question.component.ts` renders a static
historical card inline in the event list. It carries the
question text, the option list with the user's pick highlighted,
and the typed-text answer if "Type something" was used. A
`cancelled` payload renders as a faded card with a `Cancelled`
badge.

```
┌── 3 questions ───────────────────────── 14:32:07 ──┐
│                                                    │
│ ⌗ split  How should we split the PRs?              │
│   ○ One PR with all changes                        │
│   ● Two stacked PRs                  ← chosen      │
│   ○ Three PRs, one per concern                     │
│ ────────────────────────────────────────────────── │
│ ⌗ tests  Should we keep the old tests?             │
│   ☐ Keep                                           │
│   ☑ Migrate                          ← chosen      │
│   ☐ Delete                                         │
│ ────────────────────────────────────────────────── │
│ ⌗ note   Anything else?                            │
│   ○ (no preset options) → "I want one PR with     │
│     two stacked commits"                          │
│                                                    │
└────────────────────────────────────────────────────┘
```

| Region | Token |
|---|---|
| Card border | `--color-info-border` |
| Card background | `--color-info-bg` |
| Card radius | `--radius-lg` |
| `n questions` chip (top-left) | `--font-size-xs`, `--font-weight-semibold`, `--color-info-text`, `--color-bg-elevated`, `--radius-full`, `var(--space-1) var(--space-3)` |
| Per-question header chip `⌗ name` | `--font-size-xs`, `--font-mono`, `--color-text-secondary`, `--color-bg-inset`, `--radius-md` |
| Question text | `--color-text-primary`, `--font-size-base`, rendered through `doclang` |
| Selected option dot | `--color-info-icon`, filled |
| Unselected option dot | `--color-border-default`, hollow |
| Selected option text | `--color-text-primary`, `--font-weight-medium` |
| Unselected option text | `--color-text-secondary` |
| `← chosen` annotation | `--font-size-xs`, `--color-info-text`, right-aligned |
| Per-question divider | 1 px `--color-border-muted`, `var(--space-3)` margin |
| Type-something rendering | option-row bullet + `→ "<text>"` block: text in `--font-style: italic`, `--color-text-primary`; the literal arrow `→` in `--color-info-icon` |
| Timestamp | `--font-size-xs`, `--font-mono`, `--color-text-muted`, top-right |
| `Cancelled` badge | `--color-warning-bg`, `--color-warning-text`, `--radius-full`, `var(--space-1) var(--space-3)`; whole card opacity 0.7 |

Multi-select renders multiple dots filled. If "Type something"
was used, both the synthetic option row *and* the quoted typed
text appear so a reader sees the full path the user took. If a
question's `preview` was rendered live in the modal, the chosen
option's preview is reproduced beneath the `← chosen` row
(monospace box, `--color-bg-inset`, `--font-size-sm`,
`max-height: 16em`, internal scroll); previews of unchosen
options are not preserved (they would fight for attention with
the chosen one).

The reducer resolves question events at parse time by matching
the `answer` event with the same `id`; if no answer is found
(e.g. the JSONL was truncated mid-question), the card renders
all options as unselected and shows a `--color-warning-text`
note: "No answer recorded."

## Motion

| Use | Duration | Easing | Reduced-motion fallback |
|---|---|---|---|
| Chip hover shadow | `--duration-fast` | `--easing-default` | none (still safe) |
| Chip drag lift (keyboard "lift") | `--duration-normal` | `--easing-default` | instant |
| Drop indicator slide | `--duration-fast` | `--easing-default` | jump |
| Free-form split fade-in | `--duration-normal` | `--easing-default` | none (instant insert) |
| Thinking expand | `--duration-normal` | `--easing-default` | none |
| Modal open | `--duration-normal` | `--easing-default` | instant fade-in only |
| Modal preview pane swap | `--duration-fast` | `--easing-default` | none |
| Streaming caret blink | 2 s linear infinite | — | no animation; static block |
| Status spinner | 800 ms linear infinite | — | static three-dot |
| Session-rail row hover | `--duration-fast` | `--easing-default` | none |

The global rule from `_base.scss` (the `prefers-reduced-motion`
universal selector that collapses all transitions to 0.01 ms)
already covers everything that uses CSS `transition`. The only
animations that need explicit fallbacks are the ones driven by
`@keyframes` — the caret and the spinner — and those have
explicit `@media` blocks above.

## Accessibility

This is the chat-surface-specific list on top of Grove's existing
global rules.

- **Color independence.** Every chip carries its category name
  as visible text. Status badges carry both color and glyph.
  Drop indicators carry an accessible name (`role="separator"
  aria-label="drop here"`). The historical question card uses
  text labels (`← chosen`) in addition to color and dot fill.
- **Drag has a keyboard path.** ↑/↓ buttons in every placed
  chip; `Space`-to-lift / `Esc`-to-cancel keyboard drag on the
  handle. Both paths announced via `aria-describedby` on the
  canvas.
- **Live regions.** Streaming `assistant` text uses
  `aria-live="polite"` on the containing card, so a screen
  reader announces complete sentences, not individual tokens.
  Tool cards announce on completion only (`aria-live="polite"`
  bound to the status badge). The event list announces
  "Question received" when a live modal opens.
- **Modal focus.** Question modal traps focus, restores focus
  on close to the run-header status badge (live questions have
  no triggering element on the page). Multi-question stacks
  fire an `aria-live` announcement on each "card N of M" entry
  when scrolled into view, so screen-reader users know their
  position in the stack.
- **Modal labelling.** The modal's accessible name is the first
  question's text; `aria-describedby` points at the
  `n questions` chip when more than one question is present.
  Each card's option list is `role="radiogroup"` (single-select)
  or a group of `role="checkbox"` items (multi-select).
- **"Type something" is always reachable.** It is not gated
  behind selecting a "(write in)" option — a `T` shortcut
  focuses the textarea on the currently visible card so a
  keyboard user can answer free-form without going through the
  options.
- **Form errors.** Validation messages use `aria-describedby`
  linking to a `--color-error-text` line below the field, not a
  tooltip.
- **Cost & status updates** — quiet by default. They do *not*
  announce themselves; users can opt in via a preference if it
  ever ships.

## Print

Print is the same fallback for both surface modes: text only.

```scss
@media print {
  .chat-shell { display: block; }
  .session-list,
  .preset-palette,
  .role-bar,
  .mode-picker,
  .tools-editor,
  .cwd-picker,
  .run-button,
  .abort-button,
  .drag-handle,
  .chip-actions,
  .chip-edit-affordance,
  .question-modal { display: none; }

  .canvas {
    background: transparent;
    border: 0;
    padding: 0;
  }
  .chip {
    background: transparent;
    border: 0;
    border-left: 2px solid #000;  /* deliberate hex — print-only fallback */
    border-radius: 0;
  }
  .run-view .event-tool .snippet,
  .event-question .preview-box {
    max-height: none;             /* don't clip in PDF */
  }
  .event-question {
    background: transparent;
    border: 0;
  }
}
```

The dark-mode coercion in `_base.scss @media print` already
handles theme inversion — the rules above just hide chrome that
is meaningless on paper.

Embedded chat fences print using the same global rules — they
inherit, no fence-specific work needed.

## Embed-mode contract

This section is the load-bearing one for the v2 use case.
Everything above conforms to it; this section makes the contract
explicit so future PRs cannot break it accidentally.

### Two embed atoms, no shared state

Two independent embed entry points exist. Neither imports from
the other.

- `<grove-chat-prompt-spec [spec]="…">` — renders the prompt
  builder for a `PromptSpec`. Read-only by default.
- `<grove-chat-history-spec [spec]="…">` — renders the run /
  event log for a `HistorySpec`. Always read-only.

A third trivial wrapper `<grove-chat-spec>` renders both stacked,
but it is *purely composition*: it pulls in
`<grove-chat-prompt-spec>` and `<grove-chat-history-spec>` as
children and adds no extra rules. Adding the wrapper must never
make a single-flavour embed pull in atoms it doesn't need (this
is enforced by the file-tree split in [Frontend](#frontend) and
verified by `scripts/check-chat-atom-isolation.mjs`).

### Atoms must not assume layout

A reusable component:

- **does not** set `position: fixed` / `absolute` against the
  viewport,
- **does not** read window dimensions for its own layout,
- **does not** declare `min-height: 100vh` or any vh-relative
  rule,
- **does** size itself from intrinsic content + a
  `max-width: 100%` ceiling,
- **does** clip its own internal overflow rather than relying on
  the document scroll.

Layout-level shells (`chat-shell`, `prompt-builder`, `run-view`,
`session-list`, `spec-renderer/*`) are allowed to break these
rules; atoms in `shared-atoms`/`prompt-atoms`/`run-atoms` are
not.

### Theme cascade is free

Embed mode inherits `data-theme` and `data-mode` from `<html>`
automatically because the cascade reaches it. As long as atoms
read tokens (which is the rule anyway), they re-theme correctly
inside any document.

### Two JSON shapes — one per atom

Each embed atom drives off its own shape. They share nothing
structurally so a doc may render only the prompt, only the
history, or both.

```ts
// Drives <grove-chat-prompt-spec> AND the route-mode builder.
type PromptSpec = {
  role: string;                    // role id (e.g. "plan")
  mode?: PermissionMode;           // override
  allowedTools?: string[];         // override
  cwd?: string;
  blocks: PlacedBlock[];           // canvas state
  body?: string;                   // shorthand for one free-form block
  readonly?: boolean;              // embed default = true
  inlineRun?: boolean;             // embed default = false; route ignored
};

// Drives <grove-chat-history-spec> AND the route-mode replay path.
type HistorySpec = {
  source:
    | { kind: "live";     sessionId: string }   // route mode, /stream
    | { kind: "replay";   sessionId: string }   // route mode, /log
    | { kind: "recorded"; jsonl: string }       // embed: inlined events
    | { kind: "file";     path: string };       // embed: file under wiki root
  header?: {
    role?: string;
    mode?: PermissionMode;
    cwd?: string;
    cost?: number;
    tokensIn?: number;
    tokensOut?: number;
    durationMs?: number;
    status?: "done" | "aborted" | "timeout" | "error";
  };
  collapsed?: boolean;             // embed default = false
  expandable?: boolean;            // embed default = true
};
```

Route mode constructs a `PromptSpec` from user interaction and
(once Run is pressed, or a session is opened from the rail) a
`HistorySpec` with `source.kind` set to `"live"` or `"replay"`.
Embed mode parses each shape out of the YAML frontmatter of its
respective fence (`chat-prompt` → `PromptSpec`, `chat-history` →
`HistorySpec`).

### Run-view embed sizing

Embed run views default to `max-height: 24em` with internal
scroll. `expandable: true` (the default) renders an "Expand"
button at the bottom that flips to `max-height: none` so a long
run is fully inlined when the reader wants it.
`collapsed: true` starts with the event list closed and shows
only the header — useful for inlining many runs on one page.

### Render budget

An embed must render its initial frame within a single animation
budget (16 ms) for typical specs (≤ 12 blocks or ≤ 50 events).
Atoms therefore avoid heavy per-block work — no
syntax-highlighted previews inside chip bodies (use `--font-mono`
directly), no per-chip `IntersectionObserver`, no
`ResizeObserver`. `claude-pretty`-style tool cards run their
syntax highlighter only after first paint and only if the card
is in viewport.

### Two embed fences, two `doclang` dispatch entries

`doclang` already has a fenced-code dispatcher (it sends
`mermaid`-tagged fences to its mermaid renderer). The chat
support adds two new dispatch entries:

- `chat-prompt` → `<grove-chat-prompt-spec>` rendered inline.
- `chat-history` → `<grove-chat-history-spec>` rendered inline.

The compound `chat` fence is sugar that dispatches to a small
renderer in `spec-renderer/` which mounts both atoms. Both
fences fall back to a plain code block if the `features/chat/`
module isn't available in the build (e.g. a wiki built with
`build:wiki` and a chat-stripped flag).

### No live runs from a static wiki build

`build:wiki` produces a static GitHub-Pages bundle. In that
bundle:

- `chat-history` fences with `kind: "recorded"` or
  `kind: "file"` render fine — they're pure markup.
- `chat-prompt` fences render the read-only canvas + an *anchor*
  to the live Grove instance instead of a Run button (`Open this
  prompt in your local Grove →`).
- `chat-prompt inline-run: true` is silently downgraded to the
  same anchor — the wiki build has no agent backend.

This keeps the atoms identical between local-server and
static-wiki builds; only the Run-button atom checks the runtime
capability.

## Security

Grove is a single-user, localhost-only tool. The chat surface
makes that posture explicit: the same person controls the browser
and the CLI flag that turns the surface on, so an operator-set
ceiling on top of a client-chosen tool list would buy nothing real
and only complicate the UX. Roles in `localStorage` are therefore
authoritative for `allowedTools` and the permission mode, and the
server forwards what the client requested. The trust gate is the
`--allow-chat` flag, exactly as `--allow-edits` is the trust gate
for the document write route.

A few invariants must not regress:

- **The chat surface is enforced, not cosmetic.** Without
  `--allow-chat`, the SPA route guard refuses to register the
  `/chat` route (the user gets a 404 from the SPA shell, not a
  redirect-with-warning), and the Express router returns 404 from
  `/api/chat/*` (not 403). Returning 404 instead of 403 means a
  passive attacker cannot fingerprint Grove instances that are
  not running with chat enabled. This is the same posture as
  Grove's `/_content/.env` deny.
- Every cwd value passes through `ensureInside(allowedRoot, cwd)`
  — the same realpath-based containment the rest of Grove uses.
- `csrfOrigin` is on every state-changing route. There are no
  cookies, no sessions, no auth; CSRF is enforced through the
  `Origin === Host` check, same as `documents.ts`.
- Body parsers are per-route with explicit limits, not a global
  `express.json()`. Oversize bodies → 413, malformed bodies → 400
  via the same `jsonErrorHandler` documents already uses.
- The unix socket bridging `grove-ask` and Express lives in a
  per-session tmpdir, mode 0600, deleted on session end.
- The spawned `claude` child gets a scrubbed env. `ANTHROPIC_*`
  overrides from Grove's process (an `aclaude`-style setup, for
  example) are deliberately dropped so the chat surface always
  hits Anthropic's real endpoint with the real key the operator
  configured for `claude` itself.
- The server validates request *shape* (mode is one of the four
  known values, `cwd` is in the allowlist, `allowedTools` is a
  non-empty array of strings, prompt is under 256 KB) but does
  not filter the tool set. A client-supplied `allowedTools` of
  `["Bash"]` and `mode: "bypassPermissions"` is forwarded to
  `claude` verbatim — the gate that prevents that is the
  `--allow-chat` flag, not server-side filtering.
- `AskUserQuestion` is unconditionally appended to the spawn's
  `--disallowedTools` regardless of what the role declared, so
  the model is always routed through `mcp__grove-ask__ask_user`.
- **Embed mode never grants more capability than the route.**
  An `inline-run: true` `chat-prompt` embed in a doc still
  requires `--allow-chat`; without it the Run button is
  disabled with a tooltip ("`--allow-chat` not enabled").
  `chat-history` embeds with `source.kind: "file"` resolve the
  path through `ensureInside(docsDir, path)` — the same
  containment the rest of `_content/` uses. Question-modal
  preview images are routed through the same `_content/` mount
  as the rest of Grove and inherit the iframe-sandbox /
  off-origin restrictions.

## Verification

- **Server unit tests** cover the request-shape validator (mode,
  cwd, allowedTools shape), the cwd allowlist containment
  (mirroring `path-sandbox.test.ts`), the CSRF and body-limit
  gates, the unconditional `AskUserQuestion` disallow, and the
  gate-order regression (`requireChat` → `csrfOrigin` → parser).
- **Frontend unit tests** cover the prompt-assembly function as a
  pure mapping from canvas state to string, the stream-JSON →
  `RenderEvent` reducer against recorded fixtures, and the
  `localStorage` round-trip for roles and blocks.
- **Integration tests** run the real Express stack against a fake
  `claude` shell script that emits a recorded stream-JSON fixture,
  asserting that every event reaches SSE in order, that
  `question` events trigger `event: question` frames, that abort
  cleans up the unix socket, and that the same fixture replayed
  through `GET /log` produces an identical event sequence.
- **E2E** drives `chat-shell` in Karma against a mocked
  `EventSource`; verifies abort, answer, drag-reorder of two
  blocks, free-form-block split on double newline, and the
  question modal: multi-question stack submits as one batch,
  "Type something" returns the typed text verbatim as the
  answer string, multi-select with previews works, `1`–`4` +
  `Enter` submits, and a closed-tab-then-reopen path replays
  the pending question.
- **Atom-isolation check.** A Node script
  `scripts/check-chat-atom-isolation.mjs` parses the import
  graphs of `chat-prompt-spec` and `chat-history-spec` and fails
  the build if either reaches into the other's atoms folder. Run
  in `prepublishOnly` alongside `check:sandbox`.
- **Manual smoke**:
  ```
  node dist/server/bin/file-viewer.js ~/projects \
    --allow-chat --chat-root ~/projects \
    --chat-default-cwd ~/projects/file-viewer
  ```
  Open `/chat`, drag two blocks in, type a body, run, abort,
  answer a question.

## Open questions and v2 directions

### Visual / UX decisions (v1)

The following are locked. Each one is presented with the
rationale that locked it, so a future change is at least an
informed change.

1. **Layout: three columns on wide desktop, rail-collapsible
   below.** Session rail (260 px) · builder pane
   (`minmax(420px, 1fr)`) · run pane (`minmax(420px, 1.4fr)`),
   separated by `var(--space-6)`. Default-open at ≥ 1280 px;
   rail collapses to a 48 px hamburger column at 1024–1279 px
   (expanding-overlay on click, with a pin to keep it open);
   drawer at < 1024 px. **Why:** the user iterates on the next
   prompt while the current run streams and switches between
   recent sessions — three first-class regions. Collapsing the
   rail at narrow desktop preserves the builder + run pair,
   which is the indispensable surface.

2. **Role / mode / cwd above the canvas.** No sidebar.
   **Why:** the common case is "open the page, hit Run" — a
   sidebar adds at least one click for that case.
   Sticky-after-touch on the mode and tools-editor keeps
   manual overrides from being clobbered when switching role.

3. **Both embed halves are read-only by default.**
   `chat-history` is structurally read-only (a recording
   can't be edited). `chat-prompt` is read-only by default;
   `inline-run: true` re-enables only the Run button, never
   the canvas. **Why:** an interactive embed inside a doc is
   rarely the right thing; opting in is cheap and orthogonal.

4. **The compound `chat` fence ships.** Pure composition; no
   extra atoms. **Why:** the visual association between a
   prompt and *its* specific result is the whole point of an
   embed in long-form docs. Two adjacent fences would let an
   editor accidentally split them.

5. **Reuse existing primitives for category colors.** Six
   categories map to `--teal-*` (behavior — see note),
   `--violet-*` (output), `--amber-*` (scope), `--rose-*`
   (style), `--color-error-*` (safety), `--slate-*` (context).
   No new primitive scale. **Why:** fewer tokens, better
   cross-theme consistency, every theme already exercises
   these primitives. The "(cyan)" label for `behavior`
   survives in docs but the implementation token is teal; a
   future PR adding a real `--cyan-*` scale could swap one
   line.

6. **Drop indicator is a 2 px line in `--color-border-focus`.**
   No ghost-chip preview. **Why:** cheaper to render, easier
   to name (`role="separator"`), and does not change reflow
   height when it moves between gaps. The empty-canvas
   dropzone keeps its dashed border + tinted-background state
   for the empty-target case where a single line would be
   ambiguous.

7. **Streaming caret is `▍` (U+258D).** **Why:** renders
   cleanly in every monospace font without cropping or
   sub-pixel alignment issues. `▌` (U+258C) crops on some
   Windows mono fonts; a CSS pseudo-block requires careful
   line-height matching that breaks across the font stack.

8. **Question-modal preview pane drops below the card list
   under 720 px.** Side-by-side at ≥ 720 px so the option
   list does not reflow when previews appear. **Why:**
   horizontal scroll inside a modal is hostile to touch and
   to keyboard users (no horizontal-scroll affordance from
   `Tab`). Stacking is the correct fallback for narrow
   viewports.

9. **"Type something" is always present, never gated.**
   Single-select treats it as one more radio whose answer is
   the textarea contents. Multi-select treats it as a
   checkbox that appends the textarea contents to the answer
   array. The model never sees this option in its tool
   schema. **Why:** the value of an escape hatch is that it
   cannot be hidden. Gating it behind a toggle defeats the
   point — the user is never stuck with a closed option set.

10. **The question modal does not body-lock the run view.**
    The modal owns focus and tab; it does not own the page
    scroll. **Why:** clarifying questions reference earlier
    events ("based on what you saw in `editor.component.ts`,
    …"). The user must be able to scroll the event list
    behind the modal while answering. This is unusual UX but
    justified by the use case; the modal's `--shadow-lg` +
    backdrop dim still telegraph that it owns interaction.

11. **Mobile run-view shows a sticky one-line status on the
    Build tab.** Status dot + role label + elapsed seconds,
    pinned to the bottom of the **Build** tab while a run is
    live. **Why:** a tabbed mobile UX means the user editing
    the next prompt would otherwise have to switch to **Run**
    to confirm the run is still alive. The sticky line carries
    the status without forcing the tab switch.

12. **Inline-edit a placed chip via either pencil icon or
    `Enter` on focus.** Both. **Why:** pencil for
    discoverability (a new user sees something to click);
    `Enter` for keyboard-first users (no mouse trip). Either
    path lands in the same edit state.

13. **Cost line lives in the run header, right side.** Not
    near the assembled-prompt preview. **Why:** cost is about
    the *run*, not the prompt. A user comparing two runs
    scans across run headers, not across two prompt builders;
    putting the cost where the run identity lives keeps that
    scan single-axis.

### v2 / future directions

- **Live mode switching** requires the
  `@anthropic-ai/claude-code` Agent SDK (`canUseTool`) instead
  of headless `claude -p`. Worth a follow-up doc.
- **Resume / branch** via `claude --resume <sessionId>` for
  picking up after an abort or timeout.
- **Polished session browser** — search, filter, pin, compare,
  re-run-with-edits on top of the v1 history list.
- **Log retention policy** — automatic prune of old JSONL files
  (count- or age-based) instead of relying on manual `rm`.
- **Diff preview tab** alongside the run view: live `git diff`
  against HEAD as the agent works.
- **Cost guardrail** — soft warning at $X, hard abort at $Y;
  surfaced in the same header line.
- **Hooks integration** — let the user toggle which Grove hooks
  apply per session.
- **Markdown embed atoms.** Wire the
  `chat-prompt`/`chat-history`/`chat` fences into `doclang`'s
  fenced-code dispatcher; ship the spec parsers; add a small
  `docs/guides/embedded-chats.md` that shows authors how to
  capture and inline a recorded run.

## Mock-data preview (current state)

The frontend atoms and the route shell are landed in code as a
**visual scaffold backed entirely by mock data**. There is no
backend wiring, no SSE, no `claude` spawn, no `--allow-chat`
gate. The point of this pass is to let a human eyeball the
look and feel against the design and steer further changes
before any backend lands.

### How to run it

```bash
cd frontend && npx ng serve
```

Then open one of:

| URL | What it exercises |
|---|---|
| `/chat` | Empty state — session rail, builder with pre-populated canvas, "no session selected" right pane with deep-links to the demo states. |
| `/chat/live-1` | Live mode — running run header, in-flight tool card with spinner, streaming text with caret, and the **question modal** auto-opens with a 2-question stack (single-select + multi-select) showing previews and the Type-something escape hatch. |
| `/chat/replay-1` | Replay — full recorded run. Tool cards (`Read`, `Grep`, `Bash` error-state with snippet), thinking, streaming markdown (now static), the resolved 3-question **inline question card** showing chosen options and a typed-text answer, an aborted tool, more text, and a result card with cost line. |
| `/chat/replay-3` | Aborted — tool cards followed by the `aborted` terminal card. |
| `/chat/replay-4` | Error — the `error` terminal card with a `spawn ENOENT` payload. |
| `/chat/showcase` | Showcase — recorded run with a stand-in header so the mode/cwd/role styling is exercised without affecting the rail's session list. |

Top-bar is intentionally tagged `mock-data preview` in
`--color-warning-*` tokens so a viewer is never confused
about what they're looking at.

### What each route demonstrates visually

- **Three-column desktop layout** at ≥ 1280 px (rail · builder
  · run pane), narrows to two columns at 1024–1279 px, hides
  the rail at < 1024 px.
- **Block-chip system** with all six categories rendering
  their tinted backgrounds and accent left-bar; free-form
  blocks rendering with no left bar; context block with
  italicised path-templated body.
- **Drag-and-drop** from palette → canvas; native HTML5,
  shows the dashed dropzone tint + drop-indicator line; chips
  also reorder via ↑/↓ buttons in the actions group.
- **Run-button**, **mode picker** (segmented, 4-way),
  **role bar** with builtin/yours grouped popover.
- **Status badges** in all five states (pending, running with
  spinner, done, error, aborted) — exercised across tool
  cards and the run header.
- **Thinking blocks** (collapsed `<details>` with italic body
  and `<hr>`-style left border on expand).
- **Tool cards** with monospace summary line and snippet
  block (Bash error fixture shows the snippet + scrolling
  behavior).
- **Streaming text** with the `▍` caret on the live route;
  identical card without the caret on replay routes.
- **Result card** with success border, check icon, and the
  cost-line atom on the right.
- **Live question modal**: side-by-side preview pane at
  ≥ 720 px, single-select (radios) + multi-select
  (checkboxes), `1`–`4` keyboard hints, the always-present
  Type-something row with its textarea, footer with
  Skip-and-abort + Submit-all (disabled until every card has
  an answer or non-empty typed text).
- **Inline question card** (replay): three-question stack
  with chosen-option highlighting, typed-text "← typed"
  rendering as a quoted blockquote.
- **Terminal cards** (aborted, timeout, error) with their
  respective `--color-{warning,error}-*` styling.
- **Session-list rail** with status dots in all colors,
  relative timestamps ("just now", "Nm ago", "Nh ago",
  "Nd ago"), basenames of long cwd paths, and the active
  row's left border + background.

### What is intentionally faked

- Every route returns an SSE stream from in-process arrays.
  No `EventSource`, no socket, no `claude` spawn.
- `Run` button navigates to `/chat/live-1` and shows the
  pre-recorded "live" fixture.
- `Abort` button on the live route navigates to
  `/chat/replay-3` (so the abort UI is reachable) without
  posting to any endpoint.
- The role-selector popover and mode picker mutate local
  state only.
- The question modal's `Submit all` and `Skip & abort run`
  paths both just close the modal — no `POST /answer`.
- The dropzone-color custom property is wired but uses
  `color-mix()` against the focus ring; older browsers
  without `color-mix` fall back to a transparent dropzone
  background (still has the dashed border, so the affordance
  is intact).
- `event-text` renders markdown with a tiny in-component
  splitter (paragraphs + `##`/`###` headings only). The
  doclang integration is the first wiring step in the next
  pass.

### Wiring checklist for the next pass

When backing this with a real server, these are the seams
where the mocks are replaced. Component contracts (inputs +
outputs) do not change.

1. **`features/chat/state/mock-data.ts`** → delete; replace
   call sites with reads from the real stores
   (`roles.store.ts`, `blocks.store.ts`, `drafts.store.ts`)
   and from `core/services/chat.service.ts`.
2. **`chat-shell.component.ts` `events`/`liveQuestion`/
   `header` computeds** → drive from
   `chat.service.streamSession(id)` (live) or
   `chat.service.replaySession(id)` (replay).
3. **`chat-shell.onRun`** → call
   `chat.service.startSession(spec)` and navigate to the
   returned `sessionId`.
4. **`chat-shell.onAbort`** → call
   `chat.service.abortSession(id)`.
5. **`run-view.onAnswered`** → call
   `chat.service.answer(id, qid, payload)`.
6. **Doclang integration** — swap `event-text.component.ts`'s
   in-component markdown splitter for
   `<grove-doclang-render [markdown]="event.body">`.
7. **Static-check script** at
   `scripts/check-chat-atom-isolation.mjs` — wire into
   `prepublishOnly` once the spec-renderer atoms land in v2.

## Files this design touches when implemented

**New (v1):**

- `server/chat/{chat-router,session-manager,claude-runner,
  cwd-allowlist,chat-csrf}.ts`
- `server/chat/ask-server/index.ts`
- `shared/types/chat.ts` (PromptSpec, HistorySpec,
  RenderEvent, AskUserInput/Output, etc.)
- `frontend/src/app/features/chat/**` (atoms, shells,
  spec-renderers, state, session-list)
- `frontend/src/app/core/services/chat.service.ts`
- `frontend/src/styles/themes/_chat-categories.scss`
- `frontend/src/styles/themes/_chat-dropzone.scss`
- `scripts/check-chat-atom-isolation.mjs`

**Edited (v1):**

- `server/bin/file-viewer.ts` — CLI flags
- `server/index.ts` — mount the chat router
- `frontend/src/styles.scss` — `@use` the two new theme files
- `docs/reference/http-api.md` — new `/api/chat/*` rows
- `docs/design/color-schemes.md` — document the new tokens
- `package.json` — add `check:chat-isolation` to
  `prepublishOnly`
- `CHANGELOG.md` — `Unreleased` → `Added` once the feature
  lands

**New (v2 — markdown embed):**

- `frontend/src/app/shared/doclang/fenced-renderers/chat-prompt.ts`
- `frontend/src/app/shared/doclang/fenced-renderers/chat-history.ts`
- `frontend/src/app/shared/doclang/fenced-renderers/chat.ts`
- `docs/guides/embedded-chats.md` — author-facing how-to

**Edited (v2):**

- `frontend/src/app/shared/doclang/` — register the three new
  fence dispatch entries
- `frontend/src/app/wiki/` — bake the static-mode "Open in
  local Grove" anchor for `chat-prompt` fences
