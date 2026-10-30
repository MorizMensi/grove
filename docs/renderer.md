# grovemd-renderer

Grove's Markdown renderer, packaged as an Angular library so other
apps render documents exactly as Grove does. Grove's own app imports
it; there is one renderer.

- **Package:** `grovemd-renderer`, 0.1.0. Source in
  `frontend/projects/renderer/`, built with ng-packagr in partial
  Ivy, so any Angular from 19.2 on links it at build time (checked
  with Angular 22.2: `ng build` and a Vitest render test).
- **Peers:** `@angular/core`, `@angular/common`,
  `@angular/platform-browser`, all `>=19.2.0`. No router: links are
  the host's business.
- **Dependencies:** `unified`, `remark-parse`, `remark-gfm`,
  `remark-math`, `highlight.js`, `katex`, `mermaid`, `tslib`. They
  are dependencies, not peers: they are the renderer's own
  implementation, a host never configures them, and the security
  guarantees below depend on their versions, so the package pins
  their ranges rather than leaving them to the host. Only Angular is
  a peer, because two copies of Angular in one app do not work.

## Install

Releases are tarballs, not npm. Pin one by URL; the lockfile records
its integrity hash:

```bash
npm install https://s.mensi.at/lib/grovemd-renderer/0.1.0/grovemd-renderer-0.1.0.tgz
```

Then, in `angular.json`:

```jsonc
"styles": [
  "node_modules/katex/dist/katex.min.css",       // KaTeX's fonts and layout
  "node_modules/grovemd-renderer/renderer.css",  // defaults for every variable below
  "src/styles.css"                               // your tokens, which win
],
"allowedCommonJsDependencies": [                 // Mermaid's and unified's CJS
  "@braintree/sanitize-url", "cytoscape-cose-bilkent", "cytoscape-fcose",
  "dayjs", "extend", "fastdom"
]
```

`allowedCommonJsDependencies` only silences warnings; the build
works without it.

**Load it lazily.** Mermaid, KaTeX and highlight.js are large: an
eager import added about 1.1 MB to an Angular 22 app's initial
bundle and broke its 1 MB budget. Behind `loadComponent` the initial
bundle stayed at 262 kB and the renderer and its libraries moved to
lazy chunks; each Mermaid diagram type loads only when a diagram of
that type renders.

## Use

```ts
import { DocRendererComponent, InternalLink } from 'grovemd-renderer';

@Component({
  imports: [DocRendererComponent],
  template: `
    <grovemd-renderer
      [markdown]="source()"
      [docPath]="path()"
      [linkResolver]="links"
      [assetResolver]="assets"
      (navigate)="router.navigateByUrl($event.route)"/>`,
})
export class DocView { /* … */ }
```

### `DocRendererComponent` (`<grovemd-renderer>`)

| Member | Type | Default | Meaning |
|---|---|---|---|
| `markdown` | `string \| null` | `null` | The document. Empty or `null` renders nothing. A conversion that finishes after a newer one started is discarded. |
| `docPath` | `string` | `''` | The document's own path, as the host names it. The renderer never reads it; it hands it to the resolvers. |
| `linkResolver` | `LinkResolver` | `defaultLinkResolver` | Where a link goes. |
| `assetResolver` | `AssetResolver` | `defaultAssetResolver` | Where an image loads from. |
| `navigate` | output `InternalLink` | | A plain left click on an internal link. |
| `error` | output `unknown` | | The conversion failed. The previous document is cleared, an error state (`.grovemd-error`, `role="alert"`) shows instead, and the error also goes to Angular's `ErrorHandler`. The next document recovers. |

The host element is inline and has no styles of its own; the nodes
inside it are `display: contents` wrappers around ordinary block
elements, so the host's container sets width and padding.

### Resolvers

```ts
type LinkResolver  = (href: string, docPath: string) => ResolvedLink | null;
type AssetResolver = (src: string, docPath: string) => string | null;

type ResolvedLink =
  | { kind: 'internal'; href: string; route: string }
  | { kind: 'external'; href: string };
```

The contract, on both sides:

1. A resolver only ever sees a URL that passed `isSafeUrl`, trimmed.
   Unsafe URLs are dropped before it runs (a link keeps its text).
2. Whatever a resolver returns is checked with `isSafeUrl` again; an
   unsafe `href` or `src` is dropped. A resolver cannot reintroduce
   `javascript:`, `data:` or the like.
3. `null` from the link resolver renders the link's text without an
   anchor; `null` from the asset resolver drops the image.
4. **internal** renders `<a href="{href}" class="dl-link-screen">`. A
   plain left click (no modifier key) is prevented and emitted as
   `navigate` with the whole `InternalLink`; `route` is whatever the
   host wants back, typically the URL to pass to
   `Router.navigateByUrl`. Ctrl/Cmd/Shift/Alt clicks and middle
   clicks are left to the browser, so `href` must be a real URL (with
   the base href, if the app has one). A link with a `#fragment` also
   scrolls smoothly to that id and gets an `aria-hidden`
   `.dl-link-print` twin with the bare `#fragment` for print exports.
5. **external** renders `<a href="{href}" target="_blank"
   rel="noopener noreferrer">`.

Without resolvers the renderer fails closed: `defaultLinkResolver`
keeps `http(s):`/`mailto:` links external and bare `#fragment` links
internal, and renders every other link as text;
`defaultAssetResolver` loads no image at all. Where documents and
assets live is a decision only the host can make.

A resolver for documents served under an API, as a host would write
it (`resolveRelative` returns `null` when `..` climbs above the root):

```ts
import { AssetResolver, HAS_SCHEME_RE, LinkResolver, resolveRelative } from 'grovemd-renderer';

const dirOf = (docPath: string) => docPath.split('/').slice(0, -1);

export const links: LinkResolver = (href, docPath) => {
  if (HAS_SCHEME_RE.test(href)) return { kind: 'external', href };
  const [path, fragment] = href.split('#');
  const target = path ? resolveRelative(dirOf(docPath), path) : docPath;
  if (target === null) return null;
  const route = `/repos/o/r/docs/${target}${fragment ? '#' + fragment : ''}`;
  return { kind: 'internal', href: route, route };
};

export const assets: AssetResolver = (src, docPath) => {
  if (HAS_SCHEME_RE.test(src)) return null;           // no third-party images
  const target = resolveRelative(dirOf(docPath), src);
  return target === null ? null : `/api/v1/repos/o/r/docs/${target}`;
};
```

Grove's own resolvers, which map to its routes and `/_content/`, are
in `frontend/src/app/shared/doclang/grove-render-context.ts`.

### The rest of the API

| Export | For |
|---|---|
| `markdownToDocLang(md): Promise<DlNode>` | The pipeline the component renders: parse, `simplify`, heading ids. No Angular. A document of one block comes back as that block, not as a root with one child. |
| `toDocLang(md)`, `simplify(node)` | The pipeline's stages, for hosts that want DocLang without heading ids. `simplify` mutates its argument. |
| `DlNode` and its field types, `DlExtendedValue` | The DocLang tree. |
| `isSafeUrl(url)`, `HAS_SCHEME_RE` | The URL filter (http(s), mailto and scheme-less only), for use in resolvers. |
| `resolveRelative(dirSegments, path)` | `.`/`..` normalization that returns `null` instead of climbing above the root. |
| `defaultLinkResolver`, `defaultAssetResolver` | The fail-closed defaults, to fall back on from a host resolver. |
| `DlNodeComponent` (`<dl-node [node]>`), `DOC_RENDER_CONTEXT`, `DocRenderContext` | Rendering DocLang the host converted itself. Provide `DOC_RENDER_CONTEXT` (`docPath`, `linkResolver`, `assetResolver` as functions, and `navigate.emit`); without it the defaults apply. Grove's editor uses this for its block widgets. |

## What renders

CommonMark plus GFM tables, strikethrough and autolinks; `$…$` and
`$$…$$` math through KaTeX; fenced code highlighted for json,
typescript/ts, javascript/js, xml/html, css, bash/sh/shell,
python/py, java, yaml/yml and sql, with a language label, a copy
button and line numbers, and any other language shown as plain text
under its own label; ` ```mermaid ` fences as SVG diagrams (the
source stays visible as code if Mermaid fails). Headings get
GitHub-style slug ids, de-duplicated with `-1`, `-2`, …

Nesting is capped at 32 levels. Content nested deeper is not
dropped: it is flattened into the 32nd level as plain paragraphs (its
text kept, its formatting, links and images not), because every
recursive step after the parser grows with the nesting and 3 KB of
`>` used to overflow the stack.

Not rendered, as of 0.1.0: raw HTML (dropped with its text),
footnotes (reference and definition dropped), task-list checkboxes
(the item's text stays), and link and image titles.

## CSS contract

The renderer's styles are component styles that read CSS custom
properties and define none. `renderer.css` gives every one a default,
inside `:where()`, so it has zero specificity: any value the host
sets on `:root` (or anywhere above the renderer) wins, whatever the
stylesheet order. Map the variables onto your own tokens instead of
editing the defaults.

- **Dark mode** is `html[data-mode="dark"]`: `renderer.css`'s dark
  values apply there, and Mermaid's SVGs are inverted there.
- **KaTeX** needs `katex/dist/katex.min.css`, loaded globally.
- **Icons:** a DocLang `bi` node renders `<i class="bi bi-NAME">` and
  needs Bootstrap Icons' CSS from the host. Markdown never produces
  one.
- **Hooks:** `.dl-link-screen` (internal links), `.dl-link-print`
  (hidden on screen, shown in print), `.cm-dl-widget` on a
  `<dl-node>` host gives it a block box (Grove's editor needs this).
- **CSP:** the renderer's guarantees hold without one, but a host
  rendering untrusted documents should send at least:

  ```
  form-action 'none'; img-src 'self'; font-src 'self'; base-uri 'none';
  style-src 'self' 'unsafe-inline'
  ```

  `style-src 'unsafe-inline'` is for KaTeX and Mermaid, which write
  inline `style` attributes and a `<style>` element in each SVG. No
  document can run script. Whether Mermaid's own code runs under a
  strict `script-src 'self'` is untested here.

The variables, with `renderer.css`'s values (Grove's default palette,
emerald on stone):

| Variable | Default | Dark (`html[data-mode="dark"]`) |
|---|---|---|
| `--color-bg-inset` | `#f5f5f4` | `#0c0a09` |
| `--color-bg-hover` | `rgba(0, 0, 0, 0.04)` | `rgba(255, 255, 255, 0.05)` |
| `--color-bg-blockquote` | `transparent` | `rgba(52, 211, 153, 0.08)` |
| `--color-bg-code-block` | `#f5f5f4` | `#292524` |
| `--color-bg-code-inline` | `#ecfdf5` | `#44403c` |
| `--color-bg-table-header` | `#fafaf9` | `#44403c` |
| `--color-bg-table-stripe` | `#fafaf9` | `rgba(255, 255, 255, 0.03)` |
| `--color-text-primary` | `#1c1917` | `#e7e5e4` |
| `--color-text-secondary` | `#57534e` | `#a8a29e` |
| `--color-text-muted` | `#78716c` | `#78716c` |
| `--color-text-heading` | `#292524` | `#f5f5f4` |
| `--color-text-link` | `#047857` | `#34d399` |
| `--color-text-link-hover` | `#064e3b` | `#6ee7b7` |
| `--color-link-underline` | `rgba(4, 120, 87, 0.4)` | `rgba(52, 211, 153, 0.4)` |
| `--color-text-code` | `#292524` | `#e7e5e4` |
| `--color-text-code-inline` | `#065f46` | `#6ee7b7` |
| `--color-success-icon` | `#059669` | `#34d399` |
| `--color-border-default` | `#e7e5e4` | `#44403c` |
| `--color-border-strong` | `#d6d3d1` | `#57534e` |
| `--color-border-muted` | `#f5f5f4` | `#292524` |
| `--color-border-focus` | `#10b981` | `#34d399` |
| `--color-border-code-inline` | `#a7f3d0` | `rgba(52, 211, 153, 0.3)` |
| `--hljs-keyword` | `#7c3aed` | `#a78bfa` |
| `--hljs-literal` | `#7c3aed` | `#a78bfa` |
| `--hljs-title` | `#047857` | `#34d399` |
| `--hljs-title-class` | `#047857` | `#34d399` |
| `--hljs-title-function` | `#047857` | `#34d399` |
| `--hljs-section` | `#047857` | `#34d399` |
| `--hljs-string` | `#b45309` | `#fbbf24` |
| `--hljs-variable` | `#b45309` | `#fbbf24` |
| `--hljs-template-variable` | `#b45309` | `#fbbf24` |
| `--hljs-number` | `#0891b2` | `#22d3ee` |
| `--hljs-built-in` | `#0891b2` | `#22d3ee` |
| `--hljs-attr` | `#0891b2` | `#22d3ee` |
| `--hljs-symbol` | `#0891b2` | `#22d3ee` |
| `--hljs-regexp` | `#db2777` | `#f472b6` |
| `--hljs-link` | `#db2777` | `#f472b6` |
| `--hljs-type` | `#c2410c` | `#fb923c` |
| `--hljs-name` | `#0d9488` | `#2dd4bf` |
| `--hljs-selector-tag` | `#0d9488` | `#2dd4bf` |
| `--hljs-selector-id` | `#0d9488` | `#2dd4bf` |
| `--hljs-selector-class` | `#0d9488` | `#2dd4bf` |
| `--hljs-selector-attr` | `#0d9488` | `#2dd4bf` |
| `--hljs-selector-pseudo` | `#0d9488` | `#2dd4bf` |
| `--hljs-bullet` | `#0d9488` | `#2dd4bf` |
| `--hljs-comment` | `#78716c` | `#78716c` |
| `--hljs-doctag` | `#78716c` | `#a8a29e` |
| `--hljs-punctuation` | `#78716c` | `#a8a29e` |
| `--hljs-operator` | `#78716c` | `#a8a29e` |
| `--hljs-meta` | `#78716c` | `#a8a29e` |
| `--hljs-subst` | `#44403c` | `#d6d3d1` |
| `--hljs-formula` | `#44403c` | `#d6d3d1` |
| `--hljs-emphasis` | `inherit` | — |
| `--hljs-strong` | `inherit` | — |
| `--hljs-addition` | `#065f46` | `#6ee7b7` |
| `--hljs-addition-bg` | `#ecfdf5` | `rgba(5, 150, 105, 0.15)` |
| `--hljs-deletion` | `#991b1b` | `#fca5a5` |
| `--hljs-deletion-bg` | `#fef2f2` | `rgba(220, 38, 38, 0.15)` |
| `--font-sans` | `-apple-system, … (system stack)` | — |
| `--font-mono` | `ui-monospace, … (system stack)` | — |
| `--font-size-xs` | `0.75rem` | — |
| `--font-size-sm` | `0.875rem` | — |
| `--font-size-base` | `1rem` | — |
| `--font-size-xl` | `1.25rem` | — |
| `--font-size-2xl` | `1.5rem` | — |
| `--font-size-3xl` | `1.875rem` | — |
| `--font-size-4xl` | `2.25rem` | — |
| `--font-weight-semibold` | `600` | — |
| `--line-height-tight` | `1.25` | — |
| `--line-height-normal` | `1.6` | — |
| `--space-1` | `0.25rem` | — |
| `--space-2` | `0.5rem` | — |
| `--space-3` | `0.75rem` | — |
| `--space-4` | `1rem` | — |
| `--space-6` | `1.5rem` | — |
| `--space-8` | `2rem` | — |
| `--space-12` | `3rem` | — |
| `--radius-sm` | `4px` | — |
| `--radius-md` | `6px` | — |
| `--radius-lg` | `8px` | — |
| `--radius-full` | `9999px` | — |
| `--shadow-xs` | `0 1px 2px rgba(0, 0, 0, 0.04)` | `0 1px 2px rgba(0, 0, 0, 0.3)` |
| `--shadow-sm` | `0 1px 3px rgba(0, 0, 0, 0.06), 0 1px 2px rgba(0, 0, 0, 0.04)` | `0 1px 2px rgba(0, 0, 0, 0.3)` |
| `--duration-fast` | `100ms` | — |
| `--duration-normal` | `150ms` | — |
| `--easing-default` | `cubic-bezier(0.4, 0, 0.2, 1)` | — |

`--hljs-*` colour highlight.js token classes; `--color-bg-code-*`,
`--color-text-code*` and `--color-border-code-inline` style code
blocks and inline code; `--color-success-icon` is the copy button's
confirmation.

## Security

Documents are untrusted input: in a host like controlplane, agents
write them. What the package guarantees, whatever the resolvers
return (pinned by `security.spec.ts` with pass-through resolvers,
the most permissive a host can write):

- **URLs.** Every link and image URL passes `isSafeUrl` when Markdown
  is converted, again when a node renders, and a third time on the
  resolver's output. Only `http:`, `https:`, `mailto:` and
  scheme-less URLs survive; `javascript:`, `data:`, `vbscript:`,
  `file:`, `blob:`, any other scheme, any case, entity-encoded, or
  with control characters is dropped.
- **Raw HTML** in Markdown is dropped, block and inline, with its
  text.
- **KaTeX** runs with `trust: false`: `\href`, `\url`, `\htmlClass`,
  `\htmlStyle` and `\htmlData` produce no links, classes, styles or
  data attributes. Parse errors render inline (`throwOnError: false`).
- **Mermaid** runs with `securityLevel: 'strict'` and HTML labels off
  (labels are SVG text, so markup in a label shows as text), and a
  diagram's `%%{init}%%` directive cannot change `securityLevel`,
  `htmlLabels`, `flowchart`, `themeCSS`, `fontFamily`,
  `altFontFamily` or `themeVariables`. Strict mode alone still lets
  links, forms and images through, so every SVG then goes through a
  second DOMPurify pass of the renderer's own (separate from the
  instance Mermaid configures): no `a`, `form`, `input`, `button`,
  `textarea`, `select`, `img`, `image`, `iframe`, `object`, `embed`,
  `use` or `foreignObject`; no `href`, `xlink:href`, `action`,
  `formaction` or `src`; and no `url()`, `image-set()` or `@import`
  in any `style` attribute or `<style>` element. So `click` directives
  produce no link, and a diagram makes no request. C4's built-in
  person icons are images and do not render.
- **Code** is text: highlight.js escapes it, unknown languages are
  interpolated, never parsed as HTML.
- **DocLang fed to `DlNodeComponent` directly** gets the same render
  checks: colours are accepted only as hex, icon names only as
  `[a-z0-9-]`, and Angular's own sanitizer still guards `href` and
  `src` bindings.
- **External links** open with `rel="noopener noreferrer"`.

The limits — what the package does not and cannot promise:

- **Scheme-less URLs are the resolver's to judge.** `isSafeUrl`
  passes `/api/v1/anything` and `../../x`. An image is a GET with
  the viewer's cookies: an asset resolver that passes absolute paths
  through lets a document make the viewer's browser request any
  same-origin URL. Resolve relative to the document, refuse paths
  that climb out (`resolveRelative` returns `null`), and keep
  state-changing endpoints off GET.
- **External images** leak the viewer's IP address and the page to
  the image's host. The default loads none; a host that allows them
  should do so on purpose, with an `img-src` CSP.
- **KaTeX, Mermaid and highlight.js output is trusted** with
  `bypassSecurityTrustHtml`. The guarantees above are only as good as
  those libraries at the versions installed; Mermaid's DOMPurify has
  had advisories (Grove tracks GHSA-39q2-94rc-95cp). Keep the
  dependencies current, and keep a CSP without `'unsafe-eval'` or
  inline scripts as the second wall.
- **Heading ids come from the document.** A heading `# config` gives
  an element `id="config"`, which the browser exposes as
  `window.config`: host code must not read undeclared globals, and
  host element ids can collide with document slugs.
- **Mermaid is configured once per page.** The renderer calls
  `mermaid.initialize` with its strict settings; a host that also
  uses Mermaid shares that global.
- **Trusted Types** (`require-trusted-types-for 'script'`) are
  untested.

## Build and release

From `frontend/`:

```bash
npx ng test renderer --watch=false --browsers=ChromeHeadless   # the library's specs
npx ng build renderer                                          # → dist/grovemd-renderer
(cd dist/grovemd-renderer && npm pack)                          # → grovemd-renderer-<v>.tgz
```

`npm test` runs Grove's specs and the library's. The version lives in
`frontend/projects/renderer/package.json` and follows SemVer; within
0.x a minor release may break the API. A release is tagged
`renderer-v<version>` and its tarball published at
`https://s.mensi.at/lib/grovemd-renderer/<version>/`.
