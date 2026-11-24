# Changelog

All notable changes to Grove are documented here. This file is a
compact index; full per-release narratives live in
[`docs/changes/`](./docs/changes/overview.md).

Format loosely follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
Grove aims for [SemVer](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Corners are squircles where the browser draws them
  (`corner-shape: squircle`, Chromium 139+), with every radius
  1.8 times larger there so they look as round as before; pills and
  circles stay round. Other browsers, Safari and Firefox among them,
  render as before. The renderer follows its host: its radius
  defaults scale by the host's `--corner-k`, and its pills stay round.

### Security

- Mermaid diagrams can no longer carry links, forms or images, or
  make requests. Strict mode still let `<a>`, `<form>`, `<input>`
  and `<img>` through labels and `click` directives, so a document
  could show a password form, link anywhere, or load a same-origin
  URL with the viewer's cookies. Each SVG now goes through a second
  sanitiser that removes them and every `url()` in its CSS, labels
  are plain SVG text, and a diagram's `init` directive can no longer
  turn HTML labels, theme CSS or fonts back on. Markup in a diagram
  label now shows as text, and C4 person icons no longer render.
  Because Mermaid lays a diagram out in the live page, CSS from
  `classDef` and `style`, image shapes (`A@{ img: … }`) and colours
  like `rect url(…)` could still make the browser fetch: a diagram
  whose text names `url(`, `image-set`, `src(`, `@import`, an `img:`
  key or a CSS escape now stays code with a note, and the second
  sanitiser drops every attribute naming a URL other than `url(#id)`.
- A formula can no longer reach outside the document column (text
  placed over the sidebar): TeX sizes are capped at 10em and macro
  expansion at 1000 steps, inline math is clipped to the column, and
  nothing a document renders paints outside the renderer's box.
- Links and images written as `//host/…` or with backslashes
  (`/\host`, `\\host`, which browsers read as `//host`) no longer
  count as local paths: they are dropped, and so is any scheme-less
  URL that would leave the page's origin.

### Fixed

- `grovemd-renderer` 0.1.1: screen readers no longer read a code
  block's line numbers with the code ("1 const answer…"); the numbers
  still stay out of a copy.
- `grovemd-renderer` 0.1.1: clicking a `#section` link in a document
  moves focus to the section (a heading gets `tabindex="-1"`), so the
  next Tab continues from there instead of from the link. Nothing
  takes focus on load.
- A deeply nested document (3 KB of `>`) no longer overflows the
  stack and leaves the previous document on screen. Nesting is capped
  at 32 levels, deeper content is flattened into plain paragraphs, and
  a document that still fails to render shows an error instead of the
  old one.
- 3000 nested list items (`- - - …`) or 10000 `>` no longer fail to
  render: when the GFM parser overflows the stack, the document is
  parsed again without GFM.
- About 120 nested blockquotes no longer crash the view: the same
  32-level cap applies to the tree the view renders.
- A code block whose language is named `constructor`, `__proto__` or
  `toString` no longer stops the rest of the document rendering; it
  shows as plain code.
- A document full of diagrams can no longer freeze the page: diagrams
  render one at a time, at most 20 per document (the rest stay as
  code with a note), and code blocks over 64 KB are shown without
  highlighting.
- Headings always get distinct ids: `# a`, `# a`, `# a-1` used to
  give two `a-1`. A heading whose id would start with `mermaid-` gets
  a suffix, so it never picks up a diagram's styles.

### Removed

- Dropped the `csrfOrigin` (Origin === Host) gate from every route on
  the server: the document write surface (PUT/POST/DELETE
  `/api/documents`) and the entire chat router. The gate was
  rejecting legitimate same-origin SPA traffic — Angular
  `HttpClient`'s XHR doesn't attach an `Origin` header on same-origin
  GETs, which surfaced as 403 `bad-origin` on `GET /api/chat/sessions`,
  `GET /api/chat/sessions/:id/log`, and the SSE stream. Grove is a
  single-user localhost tool and same-origin policy already prevents
  cross-origin reads of these endpoints; the `--allow-edits` flag
  remains the real authorization gate for writes. The `csrfOrigin`
  middleware, its tests, and the chat-side re-export
  (`server/chat/chat-csrf.ts`) are gone.

### Fixed

- Chat: an unknown frame on the SSE stream (e.g. Claude's
  `stream_event` delta or any future frame type the reducer doesn't
  model) no longer crashes the run view with
  `Cannot read properties of undefined (reading 'events')`. The
  reducer now returns the prior state on unknown `frame.type`, and
  the drawer's stream subscriber guards against `undefined` state.
- Chat: clicking "+ New run" no longer freezes the tab and pegs RAM.
  The autosave effect in the prompt-builder and the drafts-store
  formed a feedback loop (adoption effect read drafts, autosave wrote
  drafts, context-block emitted `bodyChange` from `ngOnInit`). The
  loop was dormant while `GET /api/chat/cwds` was 403'd; lifting that
  gate exposed it. The adoption effect now reads drafts via
  `untracked()`, the context block no longer re-emits its body on
  mount, and `DraftsStore.set` is idempotent on structural equality
  with a 50-writes-per-second circuit breaker that throws to break
  any future thrash. A rAF watchdog also redirects the tab to
  `about:blank` if the main thread misses a frame for more than 1.5s
  in the 3 seconds following a "+ New run" click — belt-and-braces
  while we're shaking out chat-state churn.

### Changed

- A `#section` link inside a document now scrolls to the section
  without going through the router: the address bar and history no
  longer change, and opening it in a new tab opens the same
  document at that section.
- Chat: free-form prompt blocks are now uncontrolled while focused
  and only sync to the canvas on blur. Each keystroke just resizes
  the textarea (the height grows with the content, no fixed `rows`
  cap and no manual resize handle); the splitter check on `\n\n`
  runs once when focus leaves the block instead of after every
  character. The block's `bodyChange` / `split` outputs therefore
  fire much less often, which keeps the prompt-builder from
  re-rendering on every keystroke and lets long blocks expand to
  fit their content.
- Chat is now hosted in a slide-over drawer opened from a chat
  button next to the help (`?`) button in the document shell
  header, instead of a separate `/chat` route. The drawer first
  shows the session list; selecting a session (or "New chat")
  reveals chat history on top with the prompt area docked at the
  bottom. The prompt area is split into a composer column (role
  header, prompt canvas + preview, run options) and a collapsible
  preset palette on the right. Closing the drawer no longer aborts
  in-flight runs — the SSE stream is application-scoped and
  reattaches on reopen. The `/chat` and `/chat/:sessionId` URLs
  no longer match; the chat surface is reachable only via the
  header trigger.

### Fixed

- Chat: `GET /api/chat/cwds` no longer 403s the SPA's drawer-open
  fetch. The endpoint was mounted behind the chat router's blanket
  `csrfOrigin` middleware, which rejects requests whose `Origin`
  header doesn't match `Host` — but Angular `HttpClient`'s XHR
  does not attach `Origin` to same-origin GETs, so the legitimate
  SPA hit was the only thing the gate ever blocked. Same-origin
  policy already prevents cross-origin attackers from reading a
  JSON response; the response itself is just the configured
  `--chat-root` paths. The `csrfOrigin` gate stays on the
  state-changing POST routes and on `/sessions` / SSE reads (which
  do leak project file content).
- Chat: typing in a free-form prompt block no longer reverses the
  letters. The free-form block's autofocus pulse now runs once in
  `ngAfterViewInit` instead of on every `OnChanges`, so the caret is
  no longer reset to position 0 after each keystroke. The parent
  shell also clears the `pendingFocusId` signal once consumed so the
  autofocus input doesn't stay latched.
- Chat: the prompt-builder now adopts the server's default cwd as soon
  as `GET /api/chat/cwds` resolves, instead of staying on `(none)` until
  the user clicks the picker. Drafts for that cwd are loaded
  automatically on adoption, and switching to a cwd from an empty
  starting state no longer wipes whatever the user had already typed.
- Chat clarifying-question modal now matches design §1611 / §1555
  / §1410 polish points: each card carries `role="group"` plus a
  spec-shaped `Question N of M: <question>` aria-label so screen
  readers announce the position when entering a card; the preview
  pane caps at the design's `16em` (was `24em`); tool-card
  snippets that overflow now fade out at the bottom edge with a
  gradient overlay instead of clipping at a sharp scrollbar
  boundary.
- `GET /api/chat/sessions/:id/stream` now honors the standard SSE
  `Last-Event-ID` request header so a tab-close + reopen on a
  long-running session resumes from the last frame the client
  received instead of replaying the full history. Every frame
  emitted by the session manager carries a monotonic per-session
  sequence number, written as the SSE `id:` line so the browser
  populates `lastEventId` on its own. A missing or malformed header
  still replays everything (the original behavior). The seq counter
  is stable across the 50 MB rolling-buffer drop, so even when older
  frames have been evicted the resume is coherent.

### Changed

- `POST /api/chat/sessions` now takes the spec's single `prompt`
  string field (was `{ blocks, body }` with server-side assembly).
  The frontend assembles the prompt via the new
  `assemblePrompt(role, blocks, tail)` helper before posting, matching
  design §"Assembled prompt" / §"HTTP surface" line 366. The server
  also enforces the spec's 256 KB prompt size cap explicitly with a
  400 `prompt-too-large` (was a generic 413 from the body parser).
  Anyone scripting against `POST /api/chat/sessions` from outside the
  Grove SPA must now send `{ prompt, role, mode, cwd, allowedTools, … }`.
- `POST /api/chat/sessions/:id/answer` now uses the spec's
  `{ questionId, answer: AskUserOutput }` body shape (was
  `{ qid, answers }`) and the synthetic `event: question` SSE frame
  carries `{ id, payload }` (was `{ qid, payload }`). `AskUserOutput`
  is `{ answers: Record<string, string | string[]>, cancelled?: boolean }`
  per design §"Wire flow end-to-end". A third-party MCP-aware client
  written against the spec now interoperates without translation.
- The durable JSONL cache under `~/.cache/grove-chat/<sid>.jsonl`
  now tags synthetic lifecycle frames with the `_grove` sentinel
  per design line 393 — e.g. `{"_grove":"status","state":"done",…}`
  with data fields inline-spread, replacing the `@event`/`data`
  envelope shape. The reader still accepts legacy `@event` lines,
  so caches written by older builds continue to replay without
  losing their lifecycle frames.

### Changed

- Keyboard shortcuts that include `Cmd`/`Ctrl` (or the cross-platform
  `Mod` modifier) now fire from inside editable targets — the editor's
  contenteditable surface, inputs, textareas, selects. Bare-key
  shortcuts (`?`, `g`, `Esc`, `Alt+Z`, `Shift+F10`) still pass through
  untouched so normal typing is unaffected. The shortcut-rebind
  capture surface continues to swallow every keystroke so `Cmd+S` can
  still be recorded as a binding. Replaces the per-command
  `escapesEditableTargets` opt-in that previously gated `Cmd+E`.

### Fixed

- `Cmd+E` (Toggle edit mode) exits edit mode when pressed inside the
  editor — now via the general modifier-aware dispatcher rule rather
  than a one-off opt-in flag.

### Changed

- Rebinding a shortcut now happens in a centered popup with a
  dimmed/blurred backdrop instead of an inline input on the `?`
  overlay row. The popup auto-confirms the moment all pressed keys
  are released — `Shift+H` commits as soon as both keys lift. Press
  `Esc` or click the backdrop to cancel. The same popup opens from
  the `Cmd+K` palette by pressing `Cmd+K` again on a highlighted
  (non-readonly) command, making rebinding reachable without
  leaving the keyboard.
- Internal: introduced `<grove-modal>`, a reusable centered popup
  with backdrop, focus trap, focus restore, and Esc/backdrop close.
  The `?` help overlay, `Cmd+K` command palette, and confirm dialog
  now share this chrome instead of reimplementing it.
- Internal: the file-tree sidebar is now a standalone
  `FileSidebarComponent` under `frontend/src/app/shared/file-sidebar/`.
  No user-visible behavior change — the move sets up reuse inside a
  future command palette / keyboard-navigated file explorer popup.

### Added

- `grovemd-renderer` 0.1.0: Grove's Markdown renderer as an Angular
  library that other apps can install (Angular 19.2 to 22). The host
  decides where links and images point through two resolvers and
  handles in-app navigation itself; the renderer keeps its
  guarantees whatever they return — unsafe URLs and raw HTML
  dropped, KaTeX untrusted, Mermaid strict and re-sanitised. Grove
  now renders through the same package; the Security and Fixed
  entries above are its only visible changes. API, CSS variables and
  security limits: [`docs/renderer.md`](docs/renderer.md).
- Chat-surface mock-data preview lands at `/chat` and
  `/chat/:sessionId` as a visual scaffold backed entirely by mock
  data — no backend wiring, no SSE, no `claude` spawn yet. Exists
  so the look-and-feel of the prompt builder, run / event log,
  and live question modal can be eyeballed against
  `design-prompting.md` before the backend lands. Demo routes
  (`/chat/replay-1`, `/chat/live-1`, `/chat/replay-3`,
  `/chat/replay-4`) exercise every event kind and terminal state.
  Top bar carries a "mock-data preview" tag so a viewer is never
  confused about what they're looking at.
- Chat backend skeleton lands behind three new CLI flags:
  `--allow-chat`, `--chat-root <path>` (repeatable), and
  `--chat-default-cwd <path>`. Without `--allow-chat` both the
  `/chat` SPA route and every `/api/chat/*` HTTP route return
  **404** so chat-disabled instances are indistinguishable from
  builds where the surface was never compiled. The router stack
  (`requireChat → csrfOrigin → body parser → handler`) mirrors
  the document write surface; `cwd-allowlist.ts` runs realpath
  containment with separator-boundary and NUL-byte rejection on
  every cwd handed to a future `claude -p` spawn. The frontend
  `chat.service` now talks real `HttpClient` + `EventSource`
  against `/api/chat/*`; the SSE stream is folded by the existing
  `chat-stream.reducer` so the run-view never sees stream-JSON.
  `claude` itself is not spawned yet — the SSE handler replays a
  recorded JSONL fixture so the wire format is exercised end to
  end. Real spawn lands in the next phase.
- Chat backend now spawns real `claude -p` through a session manager.
  `server/chat/claude-runner.ts` builds the argv (always
  `--output-format stream-json --verbose`, always
  `--disallowedTools AskUserQuestion`, `ANTHROPIC_*` env scrubbed);
  `session-manager.ts` enforces 4-concurrent (overflow → 429),
  30-minute wall clock (status:timeout + SIGTERM), 50 MB rolling
  stdout buffer, and the SIGINT → +2 s SIGTERM → +5 s SIGKILL abort
  chain. `~/.cache/grove-chat/<sid>.jsonl` + `<sid>.meta.json`
  give every session durable replay so completed sessions survive
  a server restart. `GET /sessions` merges the in-memory list with
  the on-disk metas; `GET /log` replays the JSONL cache. The
  question-answer route is still mocked — wiring through the
  grove-ask MCP bridge lands in the next phase.
- Chat clarifying-question modal is now end-to-end live. Each
  spawned session gets its own grove-ask MCP server (Node child
  spawned by claude via a per-session `--mcp-config` tmpfile)
  bridged to Express over a unix socket at
  `<tmpdir>/grove-chat-XXX/grove-ask-<sid>.sock` (mode 0600 in 0700
  dir). The model invokes `mcp__grove-ask__ask_user` with the
  AskUserInput shape (1–4 questions, 12-char header cap, 2–4
  options); Express surfaces each call as `event: question` on the
  SSE stream so the live question modal can open. POST
  `/api/chat/sessions/:id/answer` carries a flat AskUserOutput
  payload back through the bridge — single-select picks come back
  as a string, multi-select as `string[]`, and the "Type something"
  free-text row replaces (single) or appends to (multi) the option
  set so a user is never trapped by the model's choices. The
  built-in `AskUserQuestion` tool is unconditionally added to
  `--disallowedTools` at the runner so the question always flows
  through the modal. Sockets, mcp-config tmpfiles and parent
  tmpdirs are cleaned up on session end.
- Command palette (`Cmd+K` / `Ctrl+K`) lists every keyboard-driven
  action with a fuzzy substring filter. Arrow keys navigate, Enter
  runs, Esc closes. Backed by a central command registry so future
  commands appear automatically.
- Rebindable keyboard shortcuts. The help overlay (`?`) now lets you
  edit any non-readonly binding inline: click the pencil, press the
  new key combination, then Enter to confirm. Conflicts within the
  same scope surface an Override prompt. Custom bindings persist in
  `localStorage`; the reset arrow clears the override and restores
  the default.
- Editor scrolls past the end of the document — the last line can be
  brought to the top of the viewport, matching Sublime/VS Code/Obsidian.
- Zen mode (`Option+Z` / `Alt+Z`) hides the breadcrumb nav and the
  file-tree sidebar so only the document chrome remains. Toggle again
  to restore.
- `Cmd+E` (macOS) / `Ctrl+E` (other) toggles between preview and edit
  for the current file when `--allow-edits` is on. Mirrors the pencil
  button.
- `?` opens a keyboard-shortcut help overlay (also reachable from a
  new `?` button next to the theme switcher). The overlay renders its
  content through the doclang `md-node` pipeline so it inherits the
  wiki's theming.
- Editor: `Tab` / `Shift+Tab` now indent / outdent the current line
  instead of moving keyboard focus.

### Fixed

- Restore browser-native `Cmd+S` / `Cmd+F` / `Cmd+Z`, `Tab` /
  `Shift+Tab` focus traversal, and `Esc`-to-close behaviour on dialogs:
  the shortcut dispatcher no longer matches read-only catalog entries
  (CodeMirror keymap, sidebar focus-dependent keys), and bails out
  early when the keystroke target is a text input or contenteditable
  surface so typed characters are never swallowed. The rebind UI in
  the help overlay now also focuses its capture input on the first
  click instead of needing two.
- `Option+Z` and `Option+N` now resolve their physical key on macOS
  US/UK layouts where the dead-key result (`Ω` and `˜`) used to be
  matched against the literal `z` / `n` and missed.
- `Alt+N` (new file) used to need two presses to focus the inline
  create input — the first press scheduled focus before Angular's
  signal-driven CD had produced the `<input>`. The shell now defers
  focus until the next paint frame.
- Creating a new file via `Alt+N` (or the sidebar's New file action)
  now redirects to the canonical SPA URL: a markdown file like
  `sth.md` lands on `/sth`, and a non-markdown file like `pic.png`
  lands on `/pic?extension=png`. Previously the redirect kept the
  literal disk filename (`/sth.md`), which then failed to resolve and
  showed a "not found" page.

### Fixed

- `GET /api/documents/raw` now sends `Cache-Control: no-store` so
  browsers don't serve stale document bodies to the editor via
  heuristic freshness.

## [0.3.0] — 2026-04-21

In-browser markdown editor (opt-in via `--allow-edits` and
`--git-commit`), `--disable-security` escape hatches starting with
`allow-symlinks`, HTML preview theme passthrough restored, and
several editor UX fixes (click below block widgets, caret in inline
spans, pencil gating, filename extensions, mobile shell).

→ Full notes: [`docs/changes/0.3.0.md`](./docs/changes/0.3.0.md)

## [0.2.0] — 2026-04-20

Sandboxed HTML and SVG previews with a source toggle. DOMPurify
runtime dependency removed in favor of iframe sandboxing.
Tightened `/_content/` CSP (`script-src 'none'`, `object-src 'none'`,
`base-uri 'none'`), dotfile deny, and path-separator-boundary
containment. Iframe sandbox invariant enforced at prepublish.

→ Full notes: [`docs/changes/0.2.0.md`](./docs/changes/0.2.0.md)

## [0.1.0]

Initial release: local markdown wiki over any folder, GFM + KaTeX +
Mermaid + highlight.js + media previews, `grove build-wiki` static
bundle, capability-gated Terminal/Zed/Claude-Code integration.

→ Full notes: [`docs/changes/0.1.0.md`](./docs/changes/0.1.0.md)

## Adding an entry

1. While in flight, add bullets under `## [Unreleased]` above in
   Keep-a-Changelog categories (`Added`, `Changed`, `Fixed`,
   `Removed`, `Security`, `Deprecated`). Keep them short.
2. On release, move that block into a new
   `docs/changes/<version>.md` with expanded narrative, replace
   the `[Unreleased]` body with `_No unreleased changes._`, and
   add a one-paragraph summary + link under `## [<version>]` here.
