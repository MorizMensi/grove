# grovemd-renderer

Grove's Markdown renderer, packaged as an Angular library so other
apps render documents exactly as Grove does. Grove's own app imports
it; there is one renderer.

- **Package:** `grovemd-renderer`, 0.1.1. Source in
  `frontend/projects/renderer/`, built with ng-packagr in partial
  Ivy, so Angular links it at build time (checked with Angular 22.2:
  `ng build` and a Vitest render test).
- **Peers:** `@angular/core`, `@angular/common`,
  `@angular/platform-browser`, all `>=19.2.0 <23`: every major the
  package has been checked with. The range widens one major at a
  time, after that major is checked. No router: links are the host's
  business.
- **Dependencies:** `unified`, `remark-parse`, `remark-gfm`,
  `remark-math`, `highlight.js`, `katex`, `mermaid`, `dompurify`,
  `tslib`. They are dependencies, not peers: they are the renderer's
  own implementation, a host never configures them, and the security
  guarantees below depend on their versions, so the package pins
  their ranges rather than leaving them to the host. Only Angular is
  a peer, because two copies of Angular in one app do not work.

## Entry points

| Import | Stable | Holds |
|---|---|---|
| `grovemd-renderer` | yes | `DocRendererComponent`, the resolver types and their defaults, `provideDocRenderContext`, `isSafeUrl`, `resolveRelative` |
| `grovemd-renderer/doclang` | yes | Markdown → DocLang without Angular (it loads in plain Node): `markdownToDocLang`, the `DlDocument`/`DlNode` types, `isSafeUrl`, `HAS_SCHEME_RE`, `resolveRelative` |
| `grovemd-renderer/editor` | **no** | For Grove's editor, which renders DocLang it converted itself: `DlNodeComponent`, `DOC_RENDER_CONTEXT`, `toDocLang`, `simplify`. It changes with Grove, in any release. |

Exports whose names start with `ɵ` connect the entry points and are
not API.

## Install

The package is not on the npm registry. It is distributed as an npm
tarball, `grovemd-renderer-<version>.tgz`; install it by URL or path,
and the lockfile records its integrity hash:

```bash
npm install <tarball-url-or-path>/grovemd-renderer-0.1.1.tgz
```

To make the tarball yourself from a Grove checkout:

```bash
cd frontend && npm ci && npx ng build renderer
(cd dist/grovemd-renderer && npm pack)    # → frontend/dist/grovemd-renderer/grovemd-renderer-<v>.tgz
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

**What loads when.** Mermaid with DOMPurify, KaTeX, and highlight.js
with its grammars each load on first use: on the first diagram, the
first formula, and the first code block that names a language. A
document without them never fetches them; code shows plain until
highlight.js arrives. In an Angular 22 app with the docs view behind
`loadComponent`, the initial bundle was 263 kB. Opening the view
statically loaded 44 kB of the renderer, down from 1082 kB when the
three libraries came in eagerly.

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
| `docPath` | `string` | `''` | The document's own path, as the host names it. The renderer never reads it; it hands it to the resolvers. A new `docPath` converts again, and the document on screen keeps the `docPath` it was converted for until the new one lands. |
| `linkResolver` | `LinkResolver` | `defaultLinkResolver` | Where a link goes. |
| `assetResolver` | `AssetResolver` | `defaultAssetResolver` | Where an image loads from. |
| `navigate` | output `InternalLink` | | A plain left click on an internal link. |
| `error` | output `unknown` | | The conversion failed. The previous document is cleared, an error state (`.grovemd-error`, `role="alert"`) shows instead, and the error also goes to Angular's `ErrorHandler`. The next document recovers. |

The host element is a block with `contain: paint`: nothing a
document renders paints outside its box. The nodes inside it are
`display: contents` wrappers around ordinary block elements, so the
host's container sets width and padding.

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
   `javascript:`, `data:`, `//other-host` or the like.
3. `null`, or a throw, from the link resolver renders the link's
   text without an anchor; from the asset resolver, it drops the
   image. The rest of the document is unaffected.
4. **internal** renders `<a href="{href}" class="dl-link-screen">`. A
   plain left click (no modifier key) is prevented and emitted as
   `navigate` with the whole `InternalLink`; `route` is whatever the
   host wants back, typically the URL to pass to
   `Router.navigateByUrl`. The renderer does not scroll: a fragment
   in `route` is the host router's to handle. Ctrl/Cmd/Shift/Alt
   clicks and middle clicks are left to the browser, so `href` must
   be a real URL (with the base href, if the app has one).
5. **external** renders `<a href="{href}" target="_blank"
   rel="noopener noreferrer">`.
6. **Bare `#fragment` links never reach a resolver.** The renderer
   keeps them on the current document: the `href` is the current
   path and query plus the fragment, so a new tab opens the same
   document; a plain click scrolls smoothly to the id, moves focus
   to it (adding `tabindex="-1"` to an element that is not focusable,
   such as a heading) so the next Tab continues from there, and emits
   no `navigate`. Nothing else moves focus: not a render, not a click
   whose id is missing, not a modified click.

Any link with a fragment also gets an `aria-hidden` `.dl-link-print`
twin pointing at the bare `#fragment`, for print exports.

Without resolvers the renderer fails closed: `defaultLinkResolver`
keeps `http(s):`/`mailto:` links external and renders every other
link as text; `defaultAssetResolver` loads no image at all. Where
documents and assets live is a decision only the host can make.

A resolver for documents served under an API, as a host would write
it (`resolveRelative` returns `null` when `..` climbs above the root):

```ts
import { AssetResolver, LinkResolver, resolveRelative } from 'grovemd-renderer';
import { HAS_SCHEME_RE } from 'grovemd-renderer/doclang';

const dirOf = (docPath: string) => docPath.split('/').slice(0, -1);

export const links: LinkResolver = (href, docPath) => {
  if (HAS_SCHEME_RE.test(href)) return { kind: 'external', href };
  const [path, fragment] = href.split('#');
  const target = resolveRelative(dirOf(docPath), path);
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
| `markdownToDocLang(md): Promise<DlDocument>` (`/doclang`) | The pipeline the component renders: parse, simplify, heading ids. Always a root with `children`, even for one block. |
| `DlDocument`, `DlNode` and its field types (`/doclang`) | The DocLang tree. |
| `isSafeUrl(url)` | The URL filter: `http(s):`, `mailto:`, and scheme-less URLs that stay on the page's origin. |
| `HAS_SCHEME_RE` (`/doclang`) | Whether a URL names a scheme, for resolvers. |
| `resolveRelative(dirSegments, path)` | `.`/`..` normalization that returns `null` instead of climbing above the root. |
| `defaultLinkResolver`, `defaultAssetResolver` | The fail-closed defaults, to fall back on from a host resolver. |
| `provideDocRenderContext(context)` | A provider for hosts that mount `DlNodeComponent` themselves: give the members you have (`docPath`, `linkResolver`, `assetResolver` as functions, `navigate.emit`, `claimDiagram`), or a factory returning them that runs in an injection context; the defaults fill in any member left out or given as `undefined`, so a member added later never breaks the host. |
| `DocRenderContext` (type) | The context's shape. Implement it through `provideDocRenderContext`, not by hand. |

## What renders

CommonMark plus GFM tables, strikethrough and autolinks; `$…$` and
`$$…$$` math through KaTeX; fenced code highlighted for json,
typescript/ts, javascript/js, xml/html, css, bash/sh/shell,
python/py, java, yaml/yml and sql, with a language label, a copy
button and line numbers (generated content with empty alternative
text, so screen readers read only the code and a copy leaves them
out), and any other language shown as plain text
under its own label; ` ```mermaid ` fences as SVG diagrams (the
source stays visible as code if Mermaid fails). Headings get
GitHub-style slug ids: a repeat gets `-1`, `-2`, …, skipping any id
an earlier heading already has, and a slug starting with `mermaid-`
gets `-heading` appended, so it never matches a diagram's scoped CSS.

Limits on what one document can make the page do:

- **Nesting** is capped at 32 levels. Content nested deeper is not
  dropped: it is flattened into the 32nd level as plain paragraphs
  (its text kept, its formatting, links and images not), because
  every recursive step after the parser grows with the nesting, and
  3 KB of `>` used to overflow the stack. The cap applies after
  parsing: the parser itself sees the whole depth, and remark-gfm
  overflows on 3000 nested `- ` or 10000 `>`, so a parse that throws
  `RangeError` is retried once without GFM (no tables, strikethrough,
  task lists or bare-URL links for that document); if that throws
  too, the error state shows. DocLang handed straight to
  `DlNodeComponent` is capped the same way.
- **Diagrams** render one after another, yielding to the page between
  them, and at most 20 per document; the rest stay as code with a
  note. A diagram the URL filter refuses (see [Security](#security))
  stays code with its own note and counts against none of the 20.
- **Highlighting** stops at 64 KB: a larger code block shows plain.
- **Math** sizes are capped at 10em (`\rule`, `\kern`, `\raisebox`),
  macro expansion at 1000 steps, and inline math is clipped to the
  column.

Not rendered, as of 0.1.1:

- block raw HTML, which is dropped with its text;
- inline raw HTML tags, which are dropped while the text between
  them stays;
- footnotes, reference and definition both dropped;
- task-list checkboxes (the item's text stays);
- link and image titles.

## CSS contract

The renderer's styles are component styles that read `--grovemd-*`
custom properties and define none. `renderer.css` gives every one a
default, inside `:where()`, so it has zero specificity: any value the
host sets on `:root` (or anywhere above the renderer) wins, whatever
the stylesheet order. Map the variables onto your own tokens instead
of editing the defaults:

```css
:root { --grovemd-color-text-link: var(--my-accent); }
```

Grove does exactly that in `frontend/src/styles/_grovemd.scss`, on
`dl-node` rather than `:root`, so that its print mode, which
redefines its tokens on `html`, still reaches every document.

- **Dark mode:** `renderer.css`'s dark values apply under
  `html[data-mode="dark"]`. Mermaid's SVGs have no dark theme of
  their own; `--grovemd-mermaid-filter` is applied to them, `none` by
  default and an inversion in `renderer.css`'s dark values. A host
  with its own dark switch sets it there.
- **KaTeX** needs `katex/dist/katex.min.css`, loaded globally.
- **Angular 22's CSS variable namespacing.** Angular 22 compiles a
  component's custom properties to `--<namespace>_name`, with an
  empty namespace unless the app calls `provideCssVarNamespacing()`.
  Left at the default, the renderer reads `--grovemd-*` as written.
  With namespacing on, it reads `--<namespace>_grovemd-*`, which
  `renderer.css` and your mapping do not define: leave namespacing
  off, or define the variables under the namespaced names.
- **Icons:** a DocLang `bi` node renders `<i class="bi bi-NAME">` and
  needs Bootstrap Icons' CSS from the host. Markdown never produces
  one.
- **Hooks:** `.dl-link-screen` (internal links), `.dl-link-print`
  (hidden on screen, shown in print), `.grovemd-error` (the error
  state), `.diagram-note` (a diagram past the limit), and
  `.cm-dl-widget` on a `<dl-node>` host, which gives it a block box
  (Grove's editor needs this).
- **CSP:** the renderer's guarantees hold without one, but they
  stop at the browser's request for what Mermaid lays out (see
  [Security](#security)), so a host rendering untrusted documents
  should send at least:

  ```
  form-action 'none'; img-src 'self'; font-src 'self'; base-uri 'none';
  style-src 'self' 'unsafe-inline'
  ```

  and narrow `img-src` and `font-src` from `'self'` to the paths its
  resolvers produce (for example, the API path the documents come
from), so that a request a
  diagram slips past the filter cannot reach any other same-origin
  endpoint with the viewer's cookies.

  `style-src 'unsafe-inline'` is for KaTeX and Mermaid, which write
  inline `style` attributes and a `<style>` element in each SVG. No
  document can run script. Whether Mermaid's own code runs under a
  strict `script-src 'self'` is untested here.

The variables, with `renderer.css`'s values (Grove's default palette,
emerald on stone). `check:renderer` fails if `renderer.css` and the
styles disagree on this list:

| Variable | Default | Dark (`html[data-mode="dark"]`) |
|---|---|---|
| `--grovemd-color-bg-inset` | `#f5f5f4` | `#0c0a09` |
| `--grovemd-color-bg-hover` | `rgba(0, 0, 0, 0.04)` | `rgba(255, 255, 255, 0.05)` |
| `--grovemd-color-bg-blockquote` | `transparent` | `rgba(52, 211, 153, 0.08)` |
| `--grovemd-color-bg-code-block` | `#f5f5f4` | `#292524` |
| `--grovemd-color-bg-code-inline` | `#ecfdf5` | `#44403c` |
| `--grovemd-color-bg-table-header` | `#fafaf9` | `#44403c` |
| `--grovemd-color-bg-table-stripe` | `#fafaf9` | `rgba(255, 255, 255, 0.03)` |
| `--grovemd-color-text-primary` | `#1c1917` | `#e7e5e4` |
| `--grovemd-color-text-secondary` | `#57534e` | `#a8a29e` |
| `--grovemd-color-text-muted` | `#78716c` | `#78716c` |
| `--grovemd-color-text-heading` | `#292524` | `#f5f5f4` |
| `--grovemd-color-text-link` | `#047857` | `#34d399` |
| `--grovemd-color-text-link-hover` | `#064e3b` | `#6ee7b7` |
| `--grovemd-color-link-underline` | `rgba(4, 120, 87, 0.4)` | `rgba(52, 211, 153, 0.4)` |
| `--grovemd-color-text-code` | `#292524` | `#e7e5e4` |
| `--grovemd-color-text-code-inline` | `#065f46` | `#6ee7b7` |
| `--grovemd-color-success-icon` | `#059669` | `#34d399` |
| `--grovemd-color-border-default` | `#e7e5e4` | `#44403c` |
| `--grovemd-color-border-strong` | `#d6d3d1` | `#57534e` |
| `--grovemd-color-border-muted` | `#f5f5f4` | `#292524` |
| `--grovemd-color-border-focus` | `#10b981` | `#34d399` |
| `--grovemd-color-border-code-inline` | `#a7f3d0` | `rgba(52, 211, 153, 0.3)` |
| `--grovemd-hljs-keyword` | `#7c3aed` | `#a78bfa` |
| `--grovemd-hljs-literal` | `#7c3aed` | `#a78bfa` |
| `--grovemd-hljs-title` | `#047857` | `#34d399` |
| `--grovemd-hljs-title-class` | `#047857` | `#34d399` |
| `--grovemd-hljs-title-function` | `#047857` | `#34d399` |
| `--grovemd-hljs-section` | `#047857` | `#34d399` |
| `--grovemd-hljs-string` | `#b45309` | `#fbbf24` |
| `--grovemd-hljs-variable` | `#b45309` | `#fbbf24` |
| `--grovemd-hljs-template-variable` | `#b45309` | `#fbbf24` |
| `--grovemd-hljs-number` | `#0891b2` | `#22d3ee` |
| `--grovemd-hljs-built-in` | `#0891b2` | `#22d3ee` |
| `--grovemd-hljs-attr` | `#0891b2` | `#22d3ee` |
| `--grovemd-hljs-symbol` | `#0891b2` | `#22d3ee` |
| `--grovemd-hljs-regexp` | `#db2777` | `#f472b6` |
| `--grovemd-hljs-link` | `#db2777` | `#f472b6` |
| `--grovemd-hljs-type` | `#c2410c` | `#fb923c` |
| `--grovemd-hljs-name` | `#0d9488` | `#2dd4bf` |
| `--grovemd-hljs-selector-tag` | `#0d9488` | `#2dd4bf` |
| `--grovemd-hljs-selector-id` | `#0d9488` | `#2dd4bf` |
| `--grovemd-hljs-selector-class` | `#0d9488` | `#2dd4bf` |
| `--grovemd-hljs-selector-attr` | `#0d9488` | `#2dd4bf` |
| `--grovemd-hljs-selector-pseudo` | `#0d9488` | `#2dd4bf` |
| `--grovemd-hljs-bullet` | `#0d9488` | `#2dd4bf` |
| `--grovemd-hljs-comment` | `#78716c` | `#78716c` |
| `--grovemd-hljs-doctag` | `#78716c` | `#a8a29e` |
| `--grovemd-hljs-punctuation` | `#78716c` | `#a8a29e` |
| `--grovemd-hljs-operator` | `#78716c` | `#a8a29e` |
| `--grovemd-hljs-meta` | `#78716c` | `#a8a29e` |
| `--grovemd-hljs-subst` | `#44403c` | `#d6d3d1` |
| `--grovemd-hljs-formula` | `#44403c` | `#d6d3d1` |
| `--grovemd-hljs-emphasis` | `inherit` | — |
| `--grovemd-hljs-strong` | `inherit` | — |
| `--grovemd-hljs-addition` | `#065f46` | `#6ee7b7` |
| `--grovemd-hljs-addition-bg` | `#ecfdf5` | `rgba(5, 150, 105, 0.15)` |
| `--grovemd-hljs-deletion` | `#991b1b` | `#fca5a5` |
| `--grovemd-hljs-deletion-bg` | `#fef2f2` | `rgba(220, 38, 38, 0.15)` |
| `--grovemd-font-sans` | `-apple-system, … (system stack)` | — |
| `--grovemd-font-mono` | `ui-monospace, … (system stack)` | — |
| `--grovemd-font-size-xs` | `0.75rem` | — |
| `--grovemd-font-size-sm` | `0.875rem` | — |
| `--grovemd-font-size-base` | `1rem` | — |
| `--grovemd-font-size-xl` | `1.25rem` | — |
| `--grovemd-font-size-2xl` | `1.5rem` | — |
| `--grovemd-font-size-3xl` | `1.875rem` | — |
| `--grovemd-font-size-4xl` | `2.25rem` | — |
| `--grovemd-font-weight-semibold` | `600` | — |
| `--grovemd-line-height-tight` | `1.25` | — |
| `--grovemd-line-height-normal` | `1.6` | — |
| `--grovemd-space-1` | `0.25rem` | — |
| `--grovemd-space-2` | `0.5rem` | — |
| `--grovemd-space-3` | `0.75rem` | — |
| `--grovemd-space-4` | `1rem` | — |
| `--grovemd-space-6` | `1.5rem` | — |
| `--grovemd-space-8` | `2rem` | — |
| `--grovemd-space-12` | `3rem` | — |
| `--grovemd-radius-sm` | `calc(4px * var(--corner-k, 1))` | — |
| `--grovemd-radius-md` | `calc(6px * var(--corner-k, 1))` | — |
| `--grovemd-radius-lg` | `calc(8px * var(--corner-k, 1))` | — |
| `--grovemd-radius-full` | `9999px` | — |
| `--grovemd-shadow-xs` | `0 1px 2px rgba(0, 0, 0, 0.04)` | `0 1px 2px rgba(0, 0, 0, 0.3)` |
| `--grovemd-shadow-sm` | `0 1px 3px rgba(0, 0, 0, 0.06), 0 1px 2px rgba(0, 0, 0, 0.04)` | `0 1px 2px rgba(0, 0, 0, 0.3)` |
| `--grovemd-duration-fast` | `100ms` | — |
| `--grovemd-duration-normal` | `150ms` | — |
| `--grovemd-easing-default` | `cubic-bezier(0.4, 0, 0.2, 1)` | — |
| `--grovemd-mermaid-filter` | `none` | `invert(93%) hue-rotate(180deg)` |

`--grovemd-hljs-*` colour highlight.js token classes;
`--grovemd-color-bg-code-*`, `--grovemd-color-text-code*` and
`--grovemd-color-border-code-inline` style code blocks and inline
code; `--grovemd-color-success-icon` is the copy button's
confirmation.

Corner shape follows the host. The renderer never sets
`corner-shape` or `--corner-k` itself. The radius defaults above are
multiplied by the host's `--corner-k` on `:root` (`1` when the host
sets none), so a host that draws squircle corners and enlarges its
radii (`--corner-k: 1.8` with `corner-shape: squircle`) gets the same
from the renderer. Pills (`--grovemd-radius-full`) set
`corner-shape: round` and stay round in such a host.

## Security

Documents are untrusted input: in many hosts, other people or
automated agents write them. What the package guarantees, whatever the resolvers
return (pinned by `security.spec.ts` with pass-through resolvers,
the most permissive a host can write):

- **URLs.** Every link and image URL passes `isSafeUrl` when Markdown
  is converted, again when a node renders, and a third time on the
  resolver's output. After TAB, CR and LF are stripped (as browsers
  do), only `http:`, `https:`, `mailto:` and scheme-less URLs that
  stay on the page's origin survive. Everything else is dropped:
  `javascript:`, `data:`, `vbscript:`, `file:`, `blob:` or any other
  scheme in any case, entity-encoded or with control characters;
  `//host`; and the backslash forms browsers read as `//host`
  (`/\host`, `\\host`, a leading `\`).
- **Raw HTML** in Markdown is dropped: a block with its text, inline
  tags without the text between them.
- **KaTeX** runs with `trust: false`: `\href`, `\url`, `\htmlClass`,
  `\htmlStyle` and `\htmlData` produce no links, classes, styles or
  data attributes. Sizes are capped at 10em and expansion at 1000
  steps; parse errors render inline (`throwOnError: false`).
- **Mermaid** runs with `securityLevel: 'strict'` and HTML labels off
  (labels are SVG text, so markup in a label shows as text), and a
  diagram's `%%{init}%%` directive cannot change `securityLevel`,
  `htmlLabels`, `flowchart`, `themeCSS`, `fontFamily`,
  `altFontFamily`, `themeVariables` or `arrowMarkerAbsolute`, at any
  depth.

  Mermaid lays a diagram out in the live page, so the browser fetches
  what its CSS and image shapes name before any sanitiser sees the
  SVG. A diagram therefore never reaches Mermaid, and stays code with
  a note, when its text with backslashes removed matches
  `url\s*\(`, `image-set`, `src\s*\(`, `@import` or `\bimg["']?\s*:`
  (case-insensitive), or its raw text holds a CSS escape
  (`\` and a hex digit). This filter (`REFUSED_DIAGRAM` in
  `mermaid.service.ts`) is a **blocklist** of the routes known to
  fetch, not a proof that no other one exists; it also refuses
  harmless diagrams whose labels merely mention `url(` or `img:`.

  Strict mode alone still lets links, forms and images through, so
  every SVG then goes through a second DOMPurify pass of the
  renderer's own (separate from the instance Mermaid configures): no
  `a`, `form`, `input`, `button`, `textarea`, `select`, `img`,
  `image`, `iframe`, `object`, `embed`, `use` or `foreignObject`; no
  `href`, `xlink:href`, `action`, `formaction` or `src`; no attribute
  of any name that holds a CSS escape or a `url(` other than
  Mermaid's own same-document `url(#id)`; and no `style` attribute or
  `<style>` text that opens `url(`, `image-set(`, `src(` or `@import`,
  closed or not (the attribute is dropped, the element emptied).

  What the package guarantees: `click` directives produce no link,
  and the SVG it inserts names no URL but `url(#id)`. That no request
  leaves while Mermaid lays a diagram out rests on the blocklist
  above, so a host should also send the CSP under
  [CSS contract](#css-contract), with `img-src` and
  `font-src` limited to what its resolvers produce. C4's built-in
  person icons are images and do not render.
- **Code** is text: highlight.js escapes it, unknown languages are
  interpolated, never parsed as HTML. A fence named after an
  `Object.prototype` member (`constructor`, `__proto__`) is plain
  code like any unknown language.
- **Layout:** nothing a document renders paints outside the
  renderer's box (`contain: paint`), and inline math is clipped to
  the column.
- **DocLang fed to `DlNodeComponent` directly** gets the same render
  checks: colours are accepted only as hex, icon names only as
  `[a-z0-9-]`, and Angular's own sanitizer still guards `href` and
  `src` bindings.
- **External links** open with `rel="noopener noreferrer"`.

The limits — what the package does not and cannot promise:

- **Same-origin URLs are the resolver's to judge.** `isSafeUrl`
  passes `/api/v1/anything` and `../../x`: scheme-less means
  same-origin, not harmless. An image is a GET with the viewer's
  cookies, so an asset resolver that passes absolute paths through
  lets a document make the viewer's browser request any same-origin
  URL. Resolve relative to the document, refuse paths that climb out
  (`resolveRelative` returns `null`), and keep state-changing
  endpoints off GET.
- **External images** leak the viewer's IP address and the page to
  the image's host. The default loads none; a host that allows them
  should do so on purpose, with an `img-src` CSP.
- **KaTeX, Mermaid and highlight.js output is trusted** with
  `bypassSecurityTrustHtml`. The guarantees above are only as good as
  those libraries at the versions installed; Mermaid's DOMPurify has
  had advisories (Grove tracks GHSA-39q2-94rc-95cp). Keep the
  dependencies current, and keep a CSP without `'unsafe-eval'` or
  inline scripts as the second wall.
- **KaTeX GHSA-238p-pmpm-9mq7** is fixed in 0.18.2, which `^0.16.38`
  cannot take. The package stays on 0.16 because Mermaid 11 depends
  on it: a second KaTeX would make the host's `katex.min.css` path
  ambiguous. The advisory needs an inherited `trust` option, and the
  renderer passes `trust: false` as an own property, so it does not
  apply here. Move to 0.18 when Mermaid does.
- **Heading ids come from the document.** A heading `# config` gives
  an element `id="config"`, and the browser exposes named elements as
  globals (`window.config`): host code must not rely on named-element
  globals (DOM clobbering), and host element ids can collide with
  document slugs. There is no global id prefix, so Grove's existing
  `#heading` links keep working.
- **Mermaid is configured once per page.** The renderer calls
  `mermaid.initialize` with its strict settings; a host that also
  uses Mermaid shares that global.
- **Trusted Types** (`require-trusted-types-for 'script'`) are
  untested.

## Versioning

The version is in `frontend/projects/renderer/package.json` and
follows SemVer. Within 0.x a minor release may break the API; the
`grovemd-renderer/editor` entry may change in any release. Releases
are tagged `renderer-v<version>` in Grove's repository, and the
changes are listed in Grove's `CHANGELOG.md`.
