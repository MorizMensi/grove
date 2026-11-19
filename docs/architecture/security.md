# Security model

Grove serves one user's folder to that user. It has no accounts, no
login and no sessions. It enforces trust boundaries so that hostile
Markdown cannot escape the renderer and hostile paths cannot escape
the docs folder. It does **not** authenticate requests or check where
they come from: whoever can reach its port can use every route the
CLI flags enable. See [Network exposure](#network-exposure-and-cross-site-requests).

## Threat model

| In-scope | Out-of-scope |
| --- | --- |
| A hostile web page trying to `fetch()` or submit forms to `localhost:3000` to read or modify docs (partly covered, see below). | A local attacker with shell access, or malware already running as the user. |
| A hostile markdown file trying to escape the renderer (XSS, exfil, script injection). | Physical access to the machine. |
| A hostile symlink inside `docsDir` pointing outside it. | A user who intentionally symlinks their docs root to `/etc`. |
| A hostile URL in a link or image (`javascript:`, `data:`, `file:`). | Traffic interception on localhost. |
| Path-traversal via `?path=../../etc/passwd`. | DoS from a local user pointing Grove at `/`. |
| A run of `claude -p` started through the chat surface, limited to the configured chat roots. | Other machines on the network: Grove listens on all interfaces and does not authenticate; restrict access outside Grove. |

Grove is **not** a multi-user service. Treat it as a CLI tool with a
web UI rather than as a web application.

## Trust boundaries

```mermaid
flowchart LR
  subgraph "Untrusted"
    URL["URL query: ?path="]
    BODY["POST/PUT body"]
    MD["markdown file contents"]
    HDR["HTTP headers (Origin, If-Unmodified-Since)"]
  end

  subgraph "Validation gates"
    Z[zod schema]
    EI["ensureInside (path-sandbox)"]
    RE[requireEdits]
    RC[requireChat]
    CWD["cwd allowlist (realpath)"]
    JO[jsonOnly]
    SAFE[isSafeUrl]
    HEX[HEX_COLOR_RE]
    ICON[SAFE_ICON_RE]
  end

  subgraph "Trusted runtime"
    FS["node:fs/promises"]
    EXEC["execFile(file, args[])"]
    GIT["git via execFile"]
    CLAUDE["claude -p via spawn"]
    DOM[Angular DOM]
  end

  URL --> EI
  BODY --> Z
  BODY --> JO
  HDR --> RE
  BODY --> RC
  RC --> CWD
  CWD --> CLAUDE
  Z --> EI
  EI --> FS
  EI --> EXEC
  RE --> FS
  MD --> SAFE
  MD --> HEX
  MD --> ICON
  SAFE --> DOM
  HEX --> DOM
  ICON --> DOM
```

## Path containment (`ensureInside`)

Source:
[`server/path-sandbox.ts`](https://github.com/MorizMensi/grove/blob/main/server/path-sandbox.ts)

Every user-supplied path flows through `ensureInside(docsDir, userPath)`
before any filesystem call. The check has **two layers**:

1. **Lexical containment.** `resolve(docsDir, userPath)` collapses
   `..` segments at the string level. If the result is not `docsDir`
   itself and does not start with `docsDir + sep`, the request is
   rejected. This catches both `..` traversal and the sibling-prefix
   bypass (`docsDir="/tmp/foo"` vs `/tmp/foobar`) without hitting the
   filesystem.

2. **Realpath containment.** `realpath(resolved)` resolves symlinks.
   The resulting path must also be inside `realpath(docsDir)`. This
   closes the case where the addressed path is inside `docsDir` but
   resolves (via symlinks within `docsDir`) to a target outside it.

Both checks run by default. `--disable-security allow-symlinks`
retains the lexical check and **skips** the realpath check.

NUL bytes (`\0`) in the input are rejected outright — some
filesystems truncate at a NUL, so a name like `../etc/passwd\0.md`
could otherwise bypass an extension allow-list.

The returned path is the **realpath** (or the symlink-resolved
parent + basename for `allowMissing` flows). Callers use it for
every subsequent `fs` call to avoid TOCTOU: if a symlink were
swapped in between `ensureInside` and the `readFile`, the realpath
we already resolved would still point at the original target.

### `allowMissing`

Create flows set `allowMissing: true` so a target path pointing at a
non-existent file doesn't fail containment. In that mode,
`realpath` is applied to the **parent** directory, and the basename
is re-joined:

```ts
const parent = await realpath(dirname(resolved));
real = join(parent, basename(resolved));
```

A missing parent still fails — `dirname(resolved)` has to exist and
resolve inside `docsDir`.

### `allowSymlinks` (`--disable-security allow-symlinks`)

Skips only the realpath containment check. The *addressed* path
still has to sit inside `docsDir` lexically. Symlinks inside
`docsDir` whose targets live outside `docsDir` will resolve to
their targets — the realpath may point anywhere.

Use when Grove is pointed at a directory that intentionally
symlinks into sibling repos (monorepo vendor dirs, workspace
mirrors). The escape hatch is per-flag rather than a blanket
"disable security" because future escape hatches will have to
justify their own name.

## Write-route middleware

```mermaid
flowchart LR
  REQ["PUT/POST/DELETE"] --> REQ_EDITS[requireEdits]
  REQ_EDITS -->|--allow-edits off| F403[403 edits-disabled]
  REQ_EDITS -->|on| JSON[jsonOnly]
  JSON -->|not JSON| F415[415 unsupported-media-type]
  JSON -->|JSON| PARSE["express.json(10mb)"]
  PARSE -->|>10mb| F413[413 too-large]
  PARSE -->|bad JSON| F400[400 bad-json]
  PARSE -->|ok| HANDLER[handler]
  HANDLER --> ENSURE[ensureInside]
  ENSURE -->|reject| F403C[403 forbidden]
  ENSURE -->|ok| FS[filesystem]
```

The diagram is the `PUT` chain. `POST` and `DELETE` take no body:
they run `requireEdits` and then the handler.

Source:
[`server/edits-middleware.ts`](https://github.com/MorizMensi/grove/blob/main/server/edits-middleware.ts),
[`server/documents.ts`](https://github.com/MorizMensi/grove/blob/main/server/documents.ts)

### `requireEdits(allowEdits)`

Short-circuits every state-changing request with
`403 edits-disabled` when `--allow-edits` is off. This is the
**real** gate — the UI pencil and sidebar affordances are only
cosmetic. A hostile tab that knows Grove is on `localhost:3000`
cannot flip the flag from the browser.

## Network exposure and cross-site requests

These properties follow from the code as it is; they are not
configurable.

- **Bind address.** `grove` calls `app.listen(port)` without a host,
  so Node listens on every interface (`::` and `0.0.0.0`). The
  startup line prints `http://localhost:<port>`, but any machine that
  can reach the port can use the API.
- **No authentication, no Origin or Host check.** No route checks
  `Origin`, `Referer` or `Host`, and Grove sends no CORS headers.
- **What the browser still blocks.** A page on another origin cannot
  read any response. Routes that need a JSON body (`PUT
  /api/documents`, `POST /api/open`, `POST /api/chat/sessions`,
  `POST /api/chat/sessions/:id/answer`) require `Content-Type:
  application/json`, which forces a CORS preflight that Grove does
  not answer, so a cross-site page cannot send them. `DELETE` is
  preflighted for the same reason.
- **What a cross-site page can do.** Body-less `POST` requests are
  "simple" requests a page on any origin can send blind:
  `POST /api/documents?path=…&kind=file|dir` creates an empty file
  or directory when `--allow-edits` is on, and
  `POST /api/chat/sessions/:id/abort` stops a chat run (session ids
  are sequential: `s-1`, `s-2`, …).
- **DNS rebinding.** A page served from a hostname that is made to
  resolve to the machine's address is same-origin with Grove, and
  Grove does not reject unknown `Host` headers. Such a page can use
  every enabled route, including the chat surface.

The chat surface accepts the permission mode from the request body,
including `bypassPermissions` (see [chat](./chat.md#security)).
Combined with the points above, `--allow-chat` on a reachable port
lets anyone who reaches it run Claude Code with tool permissions in
the chat roots.

Run Grove where only you can reach it: a host firewall that admits
loopback only, or a reverse proxy bound to `127.0.0.1` that rejects
non-loopback `Host` headers and cross-site `Origin`s on state-changing
requests. `--allow-edits` and `--allow-chat` are off by default.

### `jsonOnly`

Runs before `express.json()` and rejects any request whose
`Content-Type` is not `application/json` with 415. Without this
middleware, `express.json` silently leaves `req.body = {}` for
non-JSON bodies — a handler checking for a JSON shape would then
see "missing field" errors instead of a clear type error.

### Per-route body parser

There is no app-level `express.json()`. Each write route declares
its own:

- `PUT /api/documents` — 10 MB JSON limit.
- `POST /api/open` — default 100 KB JSON limit.
- `POST`/`DELETE /api/documents` — no body parser (create and
  delete are path-only).

Size-cap policy is visible at the route definition rather than
buried in app setup. `jsonErrorHandler` normalizes
`entity.too.large` to `413 too-large` and `entity.parse.failed` to
`400 bad-json` — without it, Express would send an HTML stack
trace.

## Atomic writes

Source:
[`server/fs-atomic.ts`](https://github.com/MorizMensi/grove/blob/main/server/fs-atomic.ts)

`PUT /api/documents` never overwrites the target file in place.
Instead:

```ts
const tmp = `${absPath}.grove-${randomSuffix()}.tmp`;
await fs.writeFile(tmp, content, { encoding: 'utf8', flag: 'wx' });
await fs.rename(tmp, absPath);   // atomic on same filesystem
```

A `finally` block unlinks `tmp` if any step fails. A crash
mid-write therefore leaves the original file untouched:

- `writeFile` with `flag: 'wx'` fails if the tmp file already
  exists (random suffix makes collisions unlikely).
- `rename` is atomic on every POSIX filesystem Grove runs on (HFS+,
  APFS, ext4, btrfs, xfs). The target's old inode is replaced
  atomically; readers see either the old or the new bytes, never a
  partial write.
- The `.tmp` suffix can briefly appear in `git status` during a
  slow write on a slow FS — an acceptable race for a local tool.

## Conflict detection (`If-Unmodified-Since`)

Grove's conflict-detection story is explicit save with optimistic
locking. The client:

1. `GET /api/documents/raw` — receives `{ content, mtime }`.
2. Edits in-browser.
3. `PUT /api/documents` — sends `If-Unmodified-Since: <mtime>`.
4. Server stats the file and compares the client's `mtime` to the
   current `mtimeMs`. Difference → `409 stale, mtime`.

The comparison runs at **second precision**:

```ts
const currentSec  = Math.floor(currentMs / 1000);
const expectedSec = Math.floor(expectedMs / 1000);
if (currentSec > expectedSec) reject();
```

HTTP dates have only second granularity. Comparing a parsed
HTTP-date back against `mtimeMs` (fractional ms) would spuriously
trip within the same second of a save. The server accepts
`If-Unmodified-Since` as either a decimal ms value or an HTTP date;
either parses to a ms value for the comparison.

There is a 1-second race window where two writers saving in the
same second could clobber each other. That's acceptable for a
single-user local wiki — collaborative editing is explicitly
out-of-scope.

## Git auto-commit

Source:
[`server/git.ts`](https://github.com/MorizMensi/grove/blob/main/server/git.ts)

When `--git-commit` is on, every successful write emits one commit
scoped to the changed file:

```
git -C <docsDir> add -- <rel>
git -C <docsDir> commit -m "grove: <verb> <rel>" --only -- <rel>
```

Security-relevant properties:

- `execFile('git', [...args])`, never `exec`. No shell, no string
  interpolation of user paths.
- `GIT_TERMINAL_PROMPT=0` is set on every invocation. A
  misconfigured credential helper cannot wedge the server by
  popping an interactive prompt.
- `--only -- <rel>` restricts the commit to the changed file —
  uncommitted changes elsewhere in the repo are not swept in.
- "Nothing to commit" exit codes are swallowed; any other git
  failure returns `500 git-failed` *after* the disk write
  succeeded. Rolling back on git failure was considered and
  rejected — a visible warning is safer than an inconsistent
  on-disk state.
- Startup validates `git rev-parse --is-inside-work-tree` plus
  `user.name` and `user.email` so the flag never silently no-ops.

## The URL filter (`isSafeUrl`)

Source:
[`frontend/projects/renderer/doclang/src/url-safety.ts`](https://github.com/MorizMensi/grove/blob/main/frontend/projects/renderer/doclang/src/url-safety.ts)

After TAB, CR and LF are removed and the value is trimmed, a URL is
safe when it is non-empty, has no control character, and either has
an `http:`, `https:` or `mailto:` scheme, or has no scheme and
resolves to the page's own origin.

| Input | Outcome |
| --- | --- |
| `https://example.com`, `mailto:hi@example.com` | allowed |
| `./other.md`, `/x/y.png`, `#section` | allowed (scheme-less, same origin) |
| `javascript:alert(1)`, `data:…`, `file:///…`, `vbscript:…`, `blob:…` | rejected |
| `//evil.example`, `/\evil.example`, `\\evil.example` | rejected (another host) |
| `http://ex\x00.com` | rejected (control character) |
| whitespace only | rejected |

The renderer applies it three times: when Markdown is converted to
DocLang (unsafe images are dropped, unsafe links keep their text),
when a node renders, and on whatever a link or asset resolver
returns. Grove's resolvers
(`frontend/src/app/shared/doclang/grove-render-context.ts`) turn
relative document links into app routes and relative images into
`/_content/` URLs; absolute `http(s)` images load from their host.

## CSS value filtering

Every style value written via `[ngStyle]` is regex-validated:

- `HEX_COLOR_RE` — matches `#rgb`, `#rrggbb`, `#rrggbbaa`.
- `SAFE_ICON_RE` — `/^[a-z0-9-]+$/` for Bootstrap Icons class
  suffixes.
- `FONT_FAMILY_MAP` — a constant allow-list of font family names.

No arbitrary strings flow into CSS.

## Iframe sandbox (`/_content/` HTML previews)

Source:
[`server/index.ts`](https://github.com/MorizMensi/grove/blob/main/server/index.ts),
[`scripts/check-sandbox-invariant.mjs`](https://github.com/MorizMensi/grove/blob/main/scripts/check-sandbox-invariant.mjs)

HTML and SVG responses from `/_content/` ship with:

```
Content-Security-Policy: sandbox allow-same-origin; script-src 'none'; object-src 'none'; base-uri 'none'
X-Content-Type-Options: nosniff
```

The `allow-same-origin` token is **load-bearing**: without it the
browser forces the response into an opaque origin, which blocks the
parent frame from reading `iframe.contentDocument` and injecting
theme CSS variables. Previews then rendered with unthemed colours.

Scripts are blocked by **two** independent mechanisms:

1. `script-src 'none'` in the CSP.
2. The **absence** of `allow-scripts` in both the iframe `sandbox`
   attribute and the CSP sandbox directive.

The iframe invariant (`allow-same-origin`, never `allow-scripts`)
is enforced at prepublish by `scripts/check-sandbox-invariant.mjs`
— a static scan over the frontend source tree. Adding
`allow-scripts` anywhere fails `npm publish`.

## Dotfile deny

`/_content/` is mounted with:

```ts
express.static(docsDir, {
  redirect: false,
  dotfiles: 'deny',     // 403 on .env, .git/config, etc.
  fallthrough: false,   // don't fall back to SPA catch-all on 403
})
```

`fallthrough: false` is critical: without it, Express calls `next()`
on the 403, which the Angular catch-all then answers with
`index.html` — turning the 403 into a 200 serving the SPA. With the
flag, the 403 is surfaced to the error handler.

## External tools

`server/open.ts#buildExec` returns a `[file, args]` pair per
action:

| Action | Platform | Command |
| --- | --- | --- |
| `terminal` | darwin | `open -a Terminal <absDir>` |
| `claude` | darwin | `osascript -e 'tell application "Terminal" to do script "cd \"<absDir>\" && claude"'` |

The `claude` action is the only one that builds a command string,
because AppleScript has no other way to drive Terminal.app. The
path is double-escaped:

```ts
const escapedForAppleScript = absDir
  .replace(/\\/g, '\\\\')
  .replace(/"/g, '\\"');
```

Backslashes stay as backslashes in the AppleScript string literal;
double quotes are escaped so the enclosing quotes don't terminate
early. The AppleScript string is then wrapped in a shell string in
the `do script` payload, which is also fenced in escaped double
quotes. The `ensureInside` check is still the load-bearing safety —
the escaping just prevents an accidental string-injection that
would change *which* directory is targeted.

## Frontend rendering

Grove renders Markdown with its own renderer library,
`grovemd-renderer`. Its guarantees and limits (raw HTML dropped,
KaTeX with `trust: false` and size caps, Mermaid in strict mode with a
URL blocklist and a second DOMPurify pass, highlight.js output only
for escaped code, nesting and diagram caps) are listed in
[the renderer's security section](../renderer.md#security).

PDF previews use `bypassSecurityTrustResourceUrl` on the `/_content/`
URL, which Angular requires for `<iframe src>`. The URL is local and
the server's path containment applies to it.

## Editor widget mounts

The CodeMirror editor's block widgets mount `DlNodeComponent`
instances via `ApplicationRef.createComponent`. Each widget:

- Passes a `DlNode` produced by the renderer's `toDocLang()`
  pipeline — the same pipeline view mode uses, so every safety
  check (URL filter, CSS validation, sanitization escape hatches)
  applies identically.
- Mounts into a dedicated host element that CodeMirror controls. A
  `destroy()` call tears the component down when the widget leaves
  the visible range.
- Responds to `mousedown` by moving the caret into the widget's
  source range (top half) or past it (bottom half), so user
  interaction stays inside the buffer — no escape path into DOM
  event handlers the document could otherwise install.

No additional sanitization is needed in the editor path because
the rendering pipeline is identical to view mode.

## Error leakage

Every response body is a `{ error: <code> }` object — clients match
on a small, enumerated vocabulary. Stack traces, absolute paths,
and raw Node errors never reach the client. The one exception is
`POST /api/open` 500 responses, which include the raw
`execFile` error message to help users distinguish "command not
found" from "no such directory" — these errors are about the
server's own environment, not about user-supplied content, so
they leak no information a user doesn't already have.

## Chat surface

With `--allow-chat`, Grove spawns `claude -p` in a directory under one
of the `--chat-root` paths. The working directory is checked against
the roots by realpath on every request, `AskUserQuestion` is always
disallowed so questions reach the browser through Grove's own MCP
tool, `ANTHROPIC_*` variables are removed from the child's
environment, and runs are capped (4 runs at once, 30 minutes each; the in-memory event history keeps the
newest 50 MiB). The permission mode and the tool lists come from the client.
Details: [chat](./chat.md#security).

## See also

- [Chat surface](./chat.md)

- [HTTP API reference](../reference/http-api.md)
- [Environment variables](../reference/environment.md)
- [Shared types reference](../reference/types.md)
- [Server layer](./server.md)
- [Editor architecture](./editor.md)
- [DocLang renderer](./doclang.md)
- [Back to architecture index](./overview.md)
