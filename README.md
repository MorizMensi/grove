# Grove

**A local Markdown wiki and editor for any folder.**

Point Grove at a directory of notes, docs or assets and it serves the
folder as a browsable web app: Markdown with GitHub-flavoured tables,
syntax highlighting, KaTeX math and Mermaid diagrams, plus previews
of images, video, audio, PDF, SVG and sandboxed HTML. With
`--allow-edits` the same view becomes a Typora-style editor that
writes back to disk. There is no database and no cloud: the folder is
the data.

```bash
npx grovemd ~/Documents/notes
# → http://localhost:3000
```

Grove is published on npm as [`grovemd`](https://www.npmjs.com/package/grovemd);
the installed command is `grove`. The newest published release is
0.3.0. The chat surface, the command palette with rebindable
shortcuts and the separate renderer library are newer than 0.3.0:
build from source to get them.

## Documentation

The full documentation is served by Grove itself at
**<https://morizmensi.github.io/grove/>** (the same pages as
[`docs/`](docs/overview.md)).

- [Getting started](docs/getting-started.md) and [Usage](docs/usage.md)
- [Editing guide](docs/guides/editing.md)
- [How it works](docs/how-it-works.md) and [Architecture](docs/architecture/overview.md)
- [Security model](docs/architecture/security.md)
- [Chat surface](docs/architecture/chat.md)
- [CLI](docs/reference/cli.md) and [HTTP API](docs/reference/http-api.md)
- [Use Grove for your own wiki](docs/wiki-for-other-repos.md)
- [The renderer library](docs/renderer.md)

## Features

**Reading.** Markdown with GFM tables, strikethrough and autolinks;
highlight.js for json, TypeScript, JavaScript, HTML/XML, CSS, Bash,
Python, Java, YAML and SQL; `$inline$` and `$$block$$` math through
KaTeX; Mermaid diagrams; heading anchors; relative links that move
inside the app without a reload; previews of media, PDF, SVG and
HTML (sandboxed, no scripts). Task-list checkboxes and footnotes are
not rendered.

**Editing** (`--allow-edits`). One canvas that looks like the reading
view: inline syntax (`**`, `_`, `` ` ``, links, heading `#`) shows only
where the caret is, and fenced code, tables, Mermaid and images render
as blocks until you click into them. `⌘S` / `Ctrl+S` saves atomically;
a file changed on disk since you opened it gives a Reload / Overwrite
/ Cancel choice. The sidebar creates and deletes files and folders.
`--git-commit` adds one `grove: <verb> <path>` commit per write.

**Navigation.** A command palette (`Mod+K`), a shortcut overview (`?`)
and rebindable keyboard shortcuts, stored in the browser.

**Chat** (`--allow-chat`, experimental). A drawer that composes a
prompt and runs Claude Code (`claude -p`) in an allowlisted directory,
streams the run back and answers its questions in the page. It needs
the `claude` CLI and is powerful: read the
[chat page](docs/architecture/chat.md) first.

**macOS integrations.** Open the current folder in Terminal, or in a
Terminal running `claude`.

**Themes.** Seven palettes (Grove, Classic Blue, Blossom, Saffron,
Iris, Ember, Cove), each in light, dark or system mode.

## Install

```bash
npx grovemd <folder>        # one-off
npm install -g grovemd      # or globally
grove <folder>
```

Requires Node 20 or newer.

## Usage

```
grove [folder] [options]
grove build-wiki --docs <path> [--out <path>] [--base-href <href>] [--site-name <name>]

Options
  --port <number>             Port to serve on (default: 3000)
  --no-open                   Do not open the browser
  --allow-edits               Enable editing (PUT/POST/DELETE /api/documents)
  --git-commit                Commit every successful write (needs --allow-edits
                              and a docs folder inside a git worktree)
  --allow-chat                Enable the chat surface (needs a --chat-root)
  --chat-root <path>          Directory a chat run may work in; repeatable
  --chat-default-cwd <path>   Pre-selected chat directory, inside a --chat-root
  --disable-security <csv>    UNSAFE escape hatches; only value: allow-symlinks
  -h, --help                  Show help
```

```bash
grove ~/docs
grove ~/docs --port 8080 --no-open
grove ~/vault --allow-edits --git-commit
grove ~/notes --allow-chat --chat-root ~/code/app
```

`folder` defaults to the current directory. Grove has no
configuration file and reads no environment variables. Every flag is
described in the [CLI reference](docs/reference/cli.md).

The Terminal and Claude actions work on macOS only; elsewhere their
buttons are hidden and the API answers 501. Editing works wherever
Node runs.

## Security in short

Grove is a single-user tool and has **no authentication**.

- **Network.** It listens on **all interfaces**, not only
  `localhost`, and checks neither `Origin` nor `Host`. Anyone who can
  reach the port can read the folder and use every enabled feature.
  Restrict access with a firewall or a loopback-only proxy, and see
  [what a cross-site page can still do](docs/architecture/security.md#network-exposure-and-cross-site-requests).
- **Paths.** Every path is resolved inside the folder, by realpath,
  so `..` and symlinks cannot escape it (unless
  `--disable-security allow-symlinks`). Dotfiles are not listed and
  `/_content/` refuses them.
- **Writes** need `--allow-edits`; the server refuses them otherwise,
  whatever the UI shows.
- **Documents are untrusted.** Raw HTML in Markdown is dropped, links
  and images are limited to `http(s)`, `mailto` and same-origin URLs,
  KaTeX and Mermaid run in their strict modes, and HTML/SVG files open
  in a sandbox without scripts.
- **Chat** runs Claude Code with the permission mode the request asks
  for, including `bypassPermissions`. Enable it only where nothing but
  your own browser can reach Grove.

Details: [security model](docs/architecture/security.md).

## Use Grove as your wiki

Grove can publish any repository's `docs/` folder as a static,
read-only wiki on GitHub Pages:

```yaml
# .github/workflows/docs.yml
name: docs
on:
  push:
    branches: [main]
    paths: [docs/**]
  workflow_dispatch:
permissions:
  contents: read
  pages: write
  id-token: write
jobs:
  wiki:
    uses: MorizMensi/grove/.github/workflows/build-wiki.yml@main
    with:
      docs: docs
      site-name: My Cool Library   # optional, defaults to the repo name
```

Enable GitHub Pages under **Settings → Pages → Source: GitHub
Actions** and push a commit that touches `docs/`. The bundle has no
write routes. Walkthrough:
[wiki-for-other-repos](docs/wiki-for-other-repos.md).

## Use the renderer in your own Angular app

Grove's Markdown renderer is also an Angular library,
`grovemd-renderer` (`frontend/projects/renderer`), for Angular 19.2 to
22. Your app decides where links and images point; the renderer keeps
its security guarantees whatever your resolvers return. API, CSS
variables and limits: [docs/renderer.md](docs/renderer.md).

## Build from source

```bash
git clone https://github.com/MorizMensi/grove.git
cd grove
npm ci && (cd frontend && npm ci)
npm run build          # add `npm run build:wiki` for grove build-wiki
node dist/server/bin/file-viewer.js <folder>
```

To run Grove permanently in the background, see
[self-hosting](docs/guides/self-hosting.md). To contribute, see
[CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
