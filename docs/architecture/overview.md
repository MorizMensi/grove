# Architecture

Deep-dive docs for Grove's internals. For a conceptual tour
written for first-time readers, start with
[how-it-works](../how-it-works.md).

## Environment

```mermaid
flowchart LR
  U["Browser"] -->|"HTTP: SPA, /api/*, /_content/*"| G["grove server"]
  G -->|"read, write"| F[("docs folder")]
  G -->|"git add, git commit (--git-commit)"| GIT[("git worktree of the folder")]
  G -->|"spawn claude -p (--allow-chat)"| CL["Claude Code CLI"]
  CL -->|"stdio MCP"| ASK["grove-ask MCP server"]
  ASK -->|"unix socket"| G
  G -->|"JSONL logs"| LOG[("~/.cache/grove-chat")]
  G -->|"open -a Terminal, osascript (macOS)"| T["Terminal.app"]
  B["grove build-wiki"] -->|"static bundle + wiki-manifest.json"| P["static host, e.g. GitHub Pages"]
  P --> U2["Browser, read-only"]
```

A running `grove` serves one folder. Only the browser calls it. It
calls the filesystem, and, when the matching flags are set, `git`,
the `claude` CLI and macOS Terminal. `grove build-wiki` produces a
static copy that needs no server.

## The six parts

```mermaid
flowchart TD
  CLI["CLI: server/bin/file-viewer.ts"]
  EXP["Express app: server/index.ts"]
  CHAT["Chat runner: server/chat/"]
  SPA["Angular SPA: frontend/src/app"]
  DL["Renderer library: frontend/projects/renderer"]
  ED["Editor: CodeMirror 6"]

  CLI -->|"createApp(docsDir, flags).listen(port)"| EXP
  EXP -->|"static SPA + /api/*"| SPA
  EXP -->|"/api/chat/*"| CHAT
  SPA -->|"listings, raw files, writes"| EXP
  SPA -->|"renders Markdown with"| DL
  SPA -->|"edit mode"| ED
  ED -->|"block widgets"| DL
```

Each layer has its own deep-dive page:

| Layer | Page | Key source |
| --- | --- | --- |
| CLI + Express | [server.md](./server.md) | [`server/`](https://github.com/MorizMensi/grove/tree/main/server) |
| Angular SPA | [frontend.md](./frontend.md) | [`frontend/src/app/`](https://github.com/MorizMensi/grove/tree/main/frontend/src/app) |
| Renderer | [doclang.md](./doclang.md) | [`frontend/projects/renderer/`](https://github.com/MorizMensi/grove/tree/main/frontend/projects/renderer) |
| Editor | [editor.md](./editor.md) | [`frontend/src/app/features/editor/`](https://github.com/MorizMensi/grove/tree/main/frontend/src/app/features/editor) |
| Wiki bundle mode | [wiki-mode.md](./wiki-mode.md) | [`server/wiki/`](https://github.com/MorizMensi/grove/tree/main/server/wiki) |
| Chat surface | [chat.md](./chat.md) | [`server/chat/`](https://github.com/MorizMensi/grove/tree/main/server/chat), [`frontend/src/app/features/chat/`](https://github.com/MorizMensi/grove/tree/main/frontend/src/app/features/chat) |

Cross-cutting:

- **[Security model](./security.md)** — trust boundaries, the URL
  filter, path containment, write-route middleware, atomic writes,
  and the CSP story for HTML previews.
- **Theming** — moved to [../design/themes.md](../design/themes.md).
  The design system has its own section; start at
  [design/overview.md](../design/overview.md).

## Source roots

| Root | Holds |
| --- | --- |
| `server/` | Express app, CLI entry, chat runner, wiki builder |
| `shared/` | Types and constants shared by server and SPA (`types/documents.ts`, `types/open.ts`, `types/chat.ts`, `content-url.ts`) |
| `frontend/src/` | The Angular 19 SPA |
| `frontend/projects/renderer/` | The `grovemd-renderer` library |

## Server-side module inventory

```
server/
├── bin/file-viewer.ts      # CLI entry + flag parsing
├── index.ts                # createApp() — wires everything
├── documents.ts            # GET/PUT/POST/DELETE /api/documents + /raw
├── capabilities.ts         # GET /api/capabilities
├── open.ts                 # POST /api/open
├── path-sandbox.ts         # ensureInside() — realpath containment
├── edits-middleware.ts     # requireEdits
├── fs-atomic.ts            # atomicWrite() — tmp+rename
├── git.ts                  # commitChange, validateGitRepo
├── security-options.ts     # --disable-security parsing
├── chat/                   # /api/chat/* — claude -p runs (see chat.md)
│   ├── chat-router.ts      # routes, requireChat gate
│   ├── session-manager.ts  # spawn, limits, abort, event history
│   ├── claude-runner.ts    # argv and environment of a run
│   ├── cwd-allowlist.ts    # --chat-root realpath check
│   ├── jsonl-log.ts        # ~/.cache/grove-chat/ logs
│   ├── ask-bridge.ts       # per-session unix socket
│   ├── mcp-config.ts       # per-session --mcp-config file
│   └── ask-server/         # grove-ask MCP server (ask_user tool)
└── wiki/
    ├── build.ts            # grove build-wiki implementation
    └── manifest.ts         # directory walk → wiki-manifest.json
```

## Frontend module inventory

```
frontend/src/app/
├── app.component.ts             # palette, shortcut capture, live region
├── app.routes.ts                # one route: '**' → DocumentShellComponent
├── features/
│   ├── document-shell/          # the routed shell, chat trigger button
│   ├── editor/
│   │   ├── editor.component.ts  # CodeMirror 6 EditorView host
│   │   ├── save.service.ts      # PUT wrapper, mtime tracking
│   │   ├── extensions/          # hybrid-markdown, block-widgets, dl-block-widget, scroll-past-end
│   │   └── services/            # block-render
│   └── chat/                    # chat drawer, prompt builder, run view, stores
├── shared/
│   ├── doclang/                 # md-node + Grove's resolvers over grovemd-renderer
│   ├── file-sidebar/            # tree, context menu, inline create
│   ├── file-preview/            # Markdown, media, PDF, sandboxed HTML/SVG
│   ├── command-palette/, help-dialog/, shortcut-capture/
│   ├── modal/, confirm-dialog/, live-region/
│   └── grove-mark/, theme-switcher/, wiki-footer/
└── core/
    ├── services/                # Document, Capabilities, Theme, Chat services
    ├── shortcuts/               # command registry, rebindable shortcuts
    ├── constants/               # file-types, theme.constants
    └── utils/                   # entry-icon, entry-link, title-from-segment
```

## Editor gate

```mermaid
flowchart LR
  FLAG["--allow-edits"]
  CAP["/api/capabilities"]
  UI["Pencil, sidebar +, context menu"]
  MW[requireEdits middleware]
  PUT["PUT/POST/DELETE /api/documents"]

  FLAG --> CAP
  CAP --> UI
  FLAG --> MW
  MW --> PUT

  style FLAG fill:#f8e8b4,stroke:#c9a227,color:#3a2e05
```

`--allow-edits` is read at CLI boot and threaded through
`createApp` to two places:

1. **`capabilitiesRouter`** — reports `supports.edits` so the SPA
   can show/hide UI affordances.
2. **`requireEdits` middleware** — the actual gate. Returns
   `403 edits-disabled` on every write verb when the flag is off.

UI hiding is cosmetic; the middleware is the gate. `--allow-chat`
works the same way through `supports.chat` and `requireChat`.

## See also

- [Rendering pipeline](../how-it-works.md#the-four-layers) — the
  same flow from a narrative angle
- [CLI reference](../reference/cli.md)
- [HTTP API reference](../reference/http-api.md)
- [Shared types reference](../reference/types.md)
- [Back to docs home](../overview.md)
