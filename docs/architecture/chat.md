# Chat surface

With `--allow-chat`, Grove runs Claude Code (`claude -p`) from the
browser. You compose a prompt in a drawer next to the document, pick a
role and a working directory, and watch the run stream back as event
cards. When the model asks a question, a modal in the page collects
the answer. Runs and their logs survive a page reload and a server
restart.

The surface needs the `claude` CLI on the server's `PATH`, configured
for the user Grove runs as. Without `--allow-chat`, every
`/api/chat/*` route answers `404 not-found` and the drawer is hidden
(`/api/capabilities` reports `supports.chat: false`).

## Enabling it

```bash
grove ~/notes --allow-chat --chat-root ~/code/project-a --chat-root ~/code/project-b \
  --chat-default-cwd ~/code/project-a
```

| Flag | Meaning |
| --- | --- |
| `--allow-chat` | Turns the surface on. Requires at least one `--chat-root`. |
| `--chat-root <path>` | A directory a run may use as its working directory, itself or any directory below it. Repeatable. |
| `--chat-default-cwd <path>` | The working directory pre-selected in the UI and used when a request names none. Must be inside a chat root, or Grove exits at startup. |

## How a run works

```mermaid
sequenceDiagram
  participant B as Browser (chat drawer)
  participant R as chat-router
  participant M as SessionManager
  participant C as claude -p
  participant A as grove-ask MCP server
  B->>R: POST /api/chat/sessions with prompt, role, mode, cwd, tools
  R->>R: validate body, realpath cwd against chat roots
  R->>M: reserve id s-N (at most 4 running)
  R->>R: create unix socket and --mcp-config file for s-N
  R->>M: spawn
  M->>C: claude -p --output-format stream-json ...
  C->>A: start grove-ask from --mcp-config
  A->>R: register on the session socket
  R-->>B: 201 sessionId
  B->>R: GET /api/chat/sessions/s-N/stream
  C-->>M: stream-json lines on stdout
  M-->>B: SSE frames with id = seq
  C->>A: tool call ask_user
  A->>R: question frame on the socket
  R-->>B: SSE event question
  B->>R: POST /api/chat/sessions/s-N/answer
  R->>A: answer
  A-->>C: tool result
  C-->>M: exit
  M-->>B: SSE event status done
```

1. The browser assembles the prompt from the drawer's blocks and
   sends it with the role's permission mode and tool lists.
2. The server validates the body, resolves the working directory by
   realpath and checks it against the chat roots, reserves a session
   id (`s-1`, `s-2`, … in order) and creates a private directory
   under the system temp dir (mode `0700`) holding the session's unix
   socket (mode `0600`) and its `--mcp-config` file.
3. It spawns, without a shell:

   ```
   claude -p --output-format stream-json --verbose \
     --mcp-config <tmp>/…json --permission-mode <mode> \
     --allowedTools <a,b,…> --disallowedTools AskUserQuestion[,…] \
     [--append-system-prompt <addendum>] -- <prompt>
   ```

   in the working directory, with the server's environment minus
   every `ANTHROPIC_*` variable.
4. Each JSON line on the child's stdout becomes one SSE frame. Grove
   adds `status` frames (`spawned`, then `done`, `aborted`, `timeout`
   or `error`), `question` frames and `answer` frames.
5. The `grove-ask` MCP server (`server/chat/ask-server/`, started by
   `claude` from the config file) exposes one tool, `ask_user`, with
   the same input shape as Claude Code's `AskUserQuestion`. A call is
   forwarded over the socket and shows as a modal in the browser; the
   answer goes back the same way. `AskUserQuestion` itself is always
   disallowed, whatever the request says, so every question reaches
   the page.
6. When the run ends, the socket and config file are removed.

## HTTP API

All routes are under `/api/chat` and answer `404 not-found` when chat
is off. Request bodies are JSON (`Content-Type: application/json`,
else `415`).

| Route | Body / query | Answer |
| --- | --- | --- |
| `GET /cwds` | — | `{ cwds: string[], default: string }` (the roots and the default working directory) |
| `POST /sessions` | see below; at most 256 KB | `201 { sessionId }`; `400 bad-body`, `bad-mode`, `allowed-tools-empty`, `bad-disallowed-tools`, `prompt-required`, `prompt-too-large`; `403 cwd-not-allowed`; `429 too-many-concurrent`; `500 context-init-failed` |
| `GET /sessions` | — | every session known in memory or on disk, newest first: `[{ id, header: { role, mode, cwd, status, startedAt, endedAt?, durationMs?, costUsd?, tokensIn?, tokensOut? } }]` |
| `GET /sessions/:id/stream` | header `Last-Event-ID` or query `?lastEventId=N` | `text/event-stream` of a running session: frames after `N`, then live frames; ends with the run. `404` for a session not in memory. |
| `GET /sessions/:id/log` | — | the session's whole JSONL log replayed as one SSE response |
| `POST /sessions/:id/answer` | `{ questionId, answer: { answers: {…}, cancelled?: true } }`, at most 100 KB | `204`; `400 bad-body`; `404`; `409 no-child-connected`; `503 bridge-unavailable` |
| `POST /sessions/:id/abort` | — | `204`; open questions are answered `cancelled`, then the child gets `SIGINT`, `SIGTERM` after 2 s and `SIGKILL` 5 s later |

`POST /sessions` body:

| Field | Type | Default | Rule |
| --- | --- | --- | --- |
| `prompt` | string | — | required, at most 256 KiB |
| `mode` | `default` \| `acceptEdits` \| `plan` \| `bypassPermissions` | `plan` | passed to `--permission-mode` |
| `allowedTools` | string[] | — | required, non-empty |
| `disallowedTools` | string[] | `[]` | `AskUserQuestion` is always added |
| `cwd` | string | `--chat-default-cwd` | must resolve inside a chat root |
| `role` | string | `plan` | a label stored with the session |
| `systemPromptAddendum` | string | — | passed to `--append-system-prompt` |

## Limits and storage

- At most **4** sessions run at once (reservations count), else `429`.
- A run is stopped after **30 minutes** of wall-clock time and ends
  with `status: timeout`.
- A running session keeps its event history in memory for reconnects;
  past **50 MiB** the oldest frames are dropped. Sequence numbers
  never restart, so a client resuming from an old id gets the oldest
  retained frame onwards.
- Every frame is appended to `~/.cache/grove-chat/<id>.jsonl`, with a
  metadata sidecar next to it. The list of sessions and `/log` read
  these files, so finished runs survive a restart. Grove never
  deletes them.

## The UI

The chat drawer slides over the document view; a button in the header
opens it. Its parts:

- **Prompt builder** — a canvas of blocks (free text and reusable
  context blocks) dragged from a palette, a role bar, a working
  directory picker, a mode picker, a tools editor and a preview of the
  assembled prompt.
- **Roles** — presets of a slash-command prefix, a permission mode and
  a tool list. Built in: Plan (`plan`), Code review (local) and
  Security review (`default`, read-only tools), Implement (TDD) and
  Implement (broad) (`acceptEdits`; broad adds `Bash` and
  `MultiEdit`), Free-form (`default`). Custom roles and blocks can be
  added, imported and exported.
- **Run view** — the run header (role, mode, directory, status, cost,
  tokens) and one card per event: text, thinking, tool calls with
  their elapsed time, questions, the result.
- **Session list** — past and running sessions.

Roles, blocks, drafts and layout sizes are kept in the browser's
`localStorage` (`grove.chat.*` keys), not on the server.

## Security

The chat surface is the most powerful thing Grove can do: it runs
Claude Code with tools, as the user Grove runs as.

What the server enforces:

- The working directory must resolve, by realpath, to a chat root or
  a directory below one; checked on every request.
- `AskUserQuestion` is always disallowed; questions go through
  `ask_user`.
- `ANTHROPIC_*` variables are removed from the child's environment.
- No shell: argv is an array, and the prompt follows `--`.
- The session socket is private to the user (`0700` directory, `0600`
  socket).

What it does **not** enforce:

- The permission mode and both tool lists come from the request body.
  The server accepts `bypassPermissions` and any tool names; roles are
  only browser-side presets.
- There is no authentication, and no `Origin` or `Host` check (see
  [security](./security.md#network-exposure-and-cross-site-requests)).
  Grove listens on all interfaces. Anyone who can reach the port, or
  a web page that reaches it through DNS rebinding, can start a run
  with `bypassPermissions` in any chat root. A cross-site page can
  also abort runs blind (`POST …/abort` needs no body).

Enable `--allow-chat` only where nothing but your own browser can
reach Grove, and keep `--chat-root` to the directories you would let
an unattended agent change.

## See also

- [Security model](./security.md)
- [Server layer](./server.md)
- [HTTP API reference](../reference/http-api.md)
