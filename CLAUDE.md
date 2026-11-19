# CLAUDE.md — developing Grove

Grove (npm `grovemd`, CLI `grove`) is a local Markdown wiki and editor
for a folder: an Express 5 server (`server/`) serving an Angular 19
SPA (`frontend/`), with the Markdown renderer packaged as the Angular
library `grovemd-renderer` (`frontend/projects/renderer/`). How it
works is in `README.md` and `docs/`; this file covers building,
testing, releasing and the invariants to keep.

**This repository is public** (GitHub `MorizMensi/grove`). Commits,
`README.md`, `docs/` and this file must not name private hosts,
deployments, personal paths or secrets.

## Layout

```
server/            Express app + CLI (TypeScript, ESM, NodeNext)
  bin/file-viewer.ts   CLI entry (serve, build-wiki)
  index.ts             createApp(): mounts every router
  documents.ts open.ts capabilities.ts    the HTTP routes
  path-sandbox.ts      ensureInside(): realpath containment
  edits-middleware.ts  requireEdits
  fs-atomic.ts git.ts security-options.ts
  chat/                /api/chat/*: claude -p runner, grove-ask MCP server
  wiki/                build-wiki: bundle copy + wiki-manifest.json
shared/            types and constants for server and SPA (@shared/* in the SPA)
frontend/src/app/  the SPA: core/ (services, shortcuts), features/ (shell, editor, chat), shared/
frontend/projects/renderer/   grovemd-renderer: src/ (stable API), doclang/ (no Angular), editor/ (unstable)
scripts/           check-sandbox-invariant.mjs, check-chat-atom-isolation.mjs, local-deploy/ (launchd example)
docs/              the user documentation, also published as the wiki by .github/workflows/pages.yml
design-prompting.md   the chat surface's design draft; code comments cite its sections
```

The SPA imports the renderer from source through the path aliases in
`frontend/tsconfig.json`; only outside hosts install the built package.

## Build

| Command | Does |
| --- | --- |
| `npm run build` | `build:frontend` (`ng build --configuration production` → `dist/frontend/browser`) then `build:server` (`tsc` → `dist/server`, `dist/shared` as siblings) |
| `npm run build:wiki` | `ng build --configuration wiki` → `dist/frontend/wiki` with the `/__GROVE_BASE__/` base-href placeholder |
| `npm run build:all` | both; needed before `grove build-wiki` |
| `cd frontend && npx ng build --configuration development --watch` | SPA watch build |
| `node dist/server/bin/file-viewer.js <folder> [flags]` | run the build |

Install dependencies with `npm ci` in the root and in `frontend/`.
Node 20 (`.nvmrc`).

## Test

| Command | Runs |
| --- | --- |
| `npm run test:server` | `node --test --import tsx 'server/**/*.test.ts'` |
| `npm run test:frontend` | `ng test --watch=false --browsers=ChromeHeadless` (Grove and renderer specs), then `check:renderer` |
| `npm test` | both |
| `cd frontend && npm run check:renderer` | `ng build renderer` + `projects/renderer/scripts/check-package.mjs`: `doclang` entry loads in plain Node without Angular, unsafe links dropped, peer ranges, and `renderer.css` defines exactly the `--grovemd-*` variables the styles read and `src/styles/_grovemd.scss` maps |
| `npm run check:sandbox` | static scan: the HTML preview iframe is `sandbox="allow-same-origin"` without `allow-scripts`; write routes chain `requireEdits`; path handlers call `ensureInside` |
| `npm run check:chat-isolation` | prompt-builder atoms and run-view atoms never import each other |

Server tests sit beside their module and use a temp dir per test.
The chat server has no automated tests; it is checked by hand.
CI (`.github/workflows/build.yml`) only builds and checks the `dist/`
layout: run the tests locally before pushing.

## Release

**Grove (npm `grovemd`).**
1. Move `CHANGELOG.md`'s `## [Unreleased]` block into
   `docs/changes/<version>.md`, leave a summary and link in
   `CHANGELOG.md` (rules at the end of that file).
2. Bump `version` in `package.json`, commit, tag `v<version>`.
3. `npm publish`. `prepublishOnly` runs `check:sandbox`,
   `check:chat-isolation` and `build:all`; `files` is `["dist/"]`.
   The `bin` path is `dist/server/bin/file-viewer.js` without a
   leading `./` (npm silently drops such bin entries).

**grovemd-renderer** (not on the npm registry; a tarball).
1. Bump `frontend/projects/renderer/package.json`, add the changes to
   `CHANGELOG.md`, update the install line in `docs/renderer.md`.
2. In `frontend/`: `npx ng test renderer --watch=false --browsers=ChromeHeadless`,
   `npm run check:renderer`, then
   `(cd dist/grovemd-renderer && npm pack)` →
   `frontend/dist/grovemd-renderer/grovemd-renderer-<version>.tgz`.
3. Tag `renderer-v<version>` and publish the tarball where its hosts
   install it from. Widen the Angular peer range one major at a time,
   after building and rendering in an app on that major; the range is
   asserted in `check-package.mjs`.

Every user-visible change adds a line under `## [Unreleased]` in
`CHANGELOG.md` (Keep a Changelog categories), in the same commit.

## Invariants

- **Paths:** every user path goes through `ensureInside(docsDir, p)`
  and the returned realpath is used for every later fs call.
- **Writes:** `requireEdits` is the gate; UI hiding is cosmetic.
  Chat routes sit behind `requireChat`, which answers 404 when off.
- **Body parsers are per route** (10 MB on `PUT /api/documents`,
  default on `/api/open`, 256 KB / 100 KB on chat); no app-level
  `express.json()`. `jsonErrorHandler` maps parser errors to
  `413 too-large` / `400 bad-json`.
- **`/_content/`:** `dotfiles: 'deny'` with `fallthrough: false` (else
  the SPA catch-all turns the 403 into a 200), and the HTML/SVG CSP
  must keep `sandbox allow-same-origin` (theme injection reads
  `iframe.contentDocument`) and `script-src 'none'`.
- **Child processes:** `execFile`/`spawn` with argv arrays. The macOS
  `claude` action builds one AppleScript string, escaped; the chat
  runner always disallows `AskUserQuestion` and strips `ANTHROPIC_*`.
- **Manifest sort** in `server/wiki/manifest.ts` must match the
  listing sort in `server/documents.ts`.
- **Renderer:** documents are untrusted. Keep `isSafeUrl` at
  conversion, render and resolver output; KaTeX `trust: false`;
  Mermaid strict mode, the `REFUSED_DIAGRAM` blocklist and the second
  DOMPurify pass. `docs/renderer.md` states the guarantees;
  `security.spec.ts` pins them. KaTeX stays on 0.16 while Mermaid 11
  depends on it.
- **Known exposure, by design so far:** the server listens on all
  interfaces and checks no `Origin`/`Host`; the chat accepts any
  permission mode from the client. `docs/architecture/security.md`
  and `docs/architecture/chat.md` say so; keep them in step with any
  change.

## Conventions

- ESM + NodeNext: server imports use `.js` extensions on TS sources.
- Standalone Angular components, OnPush, signals (`input()`,
  `output()`, `signal()`).
- Shared request/response types live in `shared/types/`.
- Keep files under about 400 lines; no `console.log` in production
  code.
- Conventional Commits (`feat(scope): …`), one logical change per
  commit, staged by path.
- Docs: `README.md` and `docs/` describe what Grove does and how to use
  it, in the present tense; build, test and release belong here. A
  new route gets an entry in `docs/reference/http-api.md` (chat routes
  in `docs/architecture/chat.md`).
