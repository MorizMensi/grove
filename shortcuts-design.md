# Shortcuts & Command Palette — Design

> Design-only document. No implementation in this PR.
> Reference: `~/IdeaProjects/ASEPR/frontend/src/app/services/shortcut.service.ts`
> and `…/components/pages/shortcut-settings/shortcut-settings.component.ts`.

## 1. Goals

1. **One registry** of every user-invokable action in Grove. Every keyboard
   shortcut and every command-palette entry is the same `Command` record —
   no duplication, no drift.
2. **Editable bindings.** All currently-working shortcuts (`?`, `Alt+Z`,
   `Cmd/Ctrl+E`, `Alt+N`, sidebar `Delete`/`F2`/`Shift+F10`) become entries
   the user can rebind, clear, or reset to default. Bindings persist in
   `localStorage`.
3. **Command palette (`Cmd/Ctrl+K`).** Fuzzy-searchable list of every
   command currently available in the active scope, with its current
   binding shown on the right.
4. **Context-scoped.** A command declares the scope(s) it lives in
   (`global`, `sidebar`, `editor`, `file-view`). The same key can mean
   different things in different scopes (e.g. `Delete` in sidebar ≠
   `Delete` in editor).
5. **No regressions.** Existing handlers in `document-shell.component.ts`
   and `file-sidebar.component.ts` migrate to the registry without
   changing observable behavior.

## 2. Non-goals

- **i18n.** Labels and descriptions are plain English strings. Grove has
  no translation pipeline today; adding one is out of scope.
- **CodeMirror keymaps.** The CM6 editor inside `EditorComponent` keeps
  its own keymap (Cmd+S, Cmd+Z, find, etc.). Those are listed in the
  registry as **read-only** entries (visible in palette/help, not
  editable here) so the palette is a complete map. Making them editable
  would require wiring through CM6's `keymap` facet — a separate effort.
- **Chord shortcuts** (`g g`, `Ctrl+K Ctrl+S`). v1 is single-stroke only.
- **Server-side persistence** of bindings. Grove is single-user
  localhost; `localStorage` is sufficient and matches ASEPR.

## 3. Inventory of current shortcuts

Source-of-truth grep on `main`:

| Where (source)                                                    | Binding              | Action                       | Scope       |
| ----------------------------------------------------------------- | -------------------- | ---------------------------- | ----------- |
| `document-shell.component.ts:471`                                 | `Alt+Z`              | Toggle Zen mode              | global      |
| `document-shell.component.ts:481`                                 | `Cmd/Ctrl+E`         | Toggle edit mode             | file-view   |
| `document-shell.component.ts:494`                                 | `?`                  | Toggle help overlay          | global      |
| `file-sidebar.component.ts:372` (`@HostListener document:keydown`)| `Alt+N`              | New file in active folder    | sidebar     |
| `file-sidebar.component.ts:195-210` (per-row `keydown`)           | `↑/↓/Home/End`       | Move focus in tree           | sidebar     |
| `file-sidebar.component.ts:207`                                   | `Esc`                | Clear sidebar focus          | sidebar     |
| `file-sidebar.component.ts:210`                                   | `Enter` / `Space`    | Activate focused entry       | sidebar     |
| `file-sidebar.component.ts:245`                                   | `Shift+F10`          | Open row context menu        | sidebar     |
| `file-sidebar.component.ts:247`                                   | `Delete`             | Delete entry (with confirm)  | sidebar     |
| `file-sidebar.component.ts:250`                                   | `F2`                 | Rename (placeholder today)   | sidebar     |
| `theme-switcher.component.ts:56` (`document:keydown.escape`)      | `Esc`                | Close theme menu             | global*     |
| CodeMirror 6 keymap (read-only entries)                           | `Cmd/Ctrl+S`         | Save                         | editor      |
| "                                                                 | `Esc`                | Exit edit mode               | editor      |
| "                                                                 | `Cmd/Ctrl+F`         | Find                         | editor      |
| "                                                                 | `Cmd/Ctrl+Z` / `…+Shift+Z` | Undo / Redo            | editor      |
| "                                                                 | `Tab` / `Shift+Tab`  | Indent / outdent             | editor      |

`*` Theme menu's `Esc` is a local UI dismiss, not a global command — it
stays a `HostListener` and is **not** registered. Same for the
sidebar's tree-navigation keys (`↑/↓/Home/End/Enter/Space/Esc`): those
are ARIA listbox semantics, not user-rebindable commands. **Rule of
thumb:** if it goes in the help overlay (`help-content.ts`), it goes in
the registry; ARIA-roving and dialog-dismiss handlers stay local.

## 4. Architecture

```
frontend/src/app/core/shortcuts/
  command.ts              types: Command, CommandScope, Binding
  command-registry.ts     CommandRegistryService (DI singleton)
  shortcut.service.ts     ShortcutService — keydown listener, bindings store
  binding-utils.ts        normalize / format / parse keyboard events
  default-commands.ts     registers every Command at app bootstrap
frontend/src/app/shared/
  command-palette/
    command-palette.component.ts   Cmd/Ctrl+K overlay
    command-palette.component.html
    command-palette.component.scss
  help-dialog/
    help-dialog.component.ts       extended: per-row "edit" + "reset"
    shortcut-edit-row.component.ts new: capture-on-focus rebind UI
```

### 4.1 `Command` type

```ts
export type CommandScope = 'global' | 'sidebar' | 'editor' | 'file-view';

export interface Command {
  /** Stable id, dot-namespaced. Used as the localStorage key. */
  id: string;                        // e.g. 'view.toggleZen'
  /** Human-readable label shown in palette and help overlay. */
  title: string;                     // e.g. 'Toggle Zen mode'
  /** One-line description shown under the title in palette. */
  description?: string;
  /** Category heading in help overlay. */
  category: 'View' | 'Navigation' | 'File' | 'Edit' | 'Sidebar' | 'Editor';
  /** Where this command is active. Empty array means everywhere. */
  scopes: CommandScope[];
  /** Default keyboard binding, or null if palette-only. */
  defaultBinding: string | null;     // e.g. 'Alt+Z', 'Cmd+E', null
  /** Optional readiness predicate. Called on keydown and on palette open. */
  when?: () => boolean;
  /** Marks bindings owned by CodeMirror — shown but not rebindable here. */
  readonly?: boolean;
  /** The thing that runs. */
  run: () => void | Promise<void>;
}
```

Notes
- `defaultBinding === null` lets palette-only commands exist (e.g. "Open
  File in Zed" — useful but no key needed).
- `readonly: true` is for the CM6 entries: they appear in palette/help
  for discoverability, the rebind UI is disabled, and `run()` either
  no-ops or focuses the editor (the user can still trigger them via the
  CM6 keymap).
- `when` is the reactivity story. Editor commands are guarded by `when:
  () => mode() === 'file-edit'`; edit-mode toggle is guarded by `when:
  () => capabilities().supports.edits && isEditableFile()`. Centralizing
  these predicates is the main reason to migrate off `HostListener`.

### 4.2 `CommandRegistryService`

```ts
@Injectable({ providedIn: 'root' })
export class CommandRegistryService {
  /** Register at app boot from default-commands.ts. */
  register(commands: Command[]): void;
  /** Read-only list used by the palette. */
  all(): readonly Command[];
  /** Filtered to a scope and `when`-passing. */
  available(scope: CommandScope): readonly Command[];
  byId(id: string): Command | undefined;
}
```

The registry is **append-only at runtime** (registered once, at
`AppComponent` construction). Tests can use `TestBed.inject(...)` and
register a fresh set per spec.

### 4.3 `ShortcutService` (mirrors ASEPR, adapted)

```ts
@Injectable({ providedIn: 'root' })
export class ShortcutService {
  // BehaviorSubject-equivalent in modern Angular: a signal.
  readonly bindings = signal<Record<string, string>>({});

  getBinding(commandId: string): string;          // custom ?? default ?? ''
  isCustom(commandId: string): boolean;
  setBinding(id: string, binding: string): { ok: boolean; conflictId?: string };
  clearBinding(id: string): void;                 // empty string = unbound
  resetBinding(id: string): void;                 // back to default

  /** Capture helper for the rebind UI. */
  bindingFromEvent(e: KeyboardEvent): string | null;

  /** Pretty-prints for display, mac/non-mac aware. */
  formatBindingForDisplay(binding: string, isMac: boolean): string;
}
```

Behavior copied verbatim from ASEPR (it's good prior art):

- **Storage key** `shortcutBindings` in `localStorage`. JSON
  `Record<commandId, binding>`. Empty string means "explicitly unbound".
- **Conflict detection** is per-scope: a binding may collide *only* if
  another command in any overlapping scope already uses it. Two
  scope-disjoint commands (e.g. sidebar `Delete` vs editor `Delete`)
  may share a binding.
- **Normalization** modifier order `Ctrl+Meta+Alt+Shift+Key`. Preserve
  ASEPR's `keyFromCode()` fallback so macOS Option-dead-keys (e.g.
  `Option+Z` → `Ω`) still resolve. Grove already does this ad-hoc in
  `isPhysicalKey()` (`document-shell.component.ts:511`) — replace it.
- **Modifier-only events return null** so `Shift` alone does not bind.
- **`?` is a special case.** It's a shifted key with no modifier in
  `event.key`. Normalizer must yield literal `?`, matching the existing
  `event.key === "?"` handler.

### 4.4 Global keydown dispatch

A single document-level listener replaces all the `HostListener`s for
registered commands:

```
keydown → shouldIgnore(target)?           // input/textarea/contenteditable
       → bindingFromEvent(e)              // 'Alt+Z' etc. or null
       → registry.available(scope).find(b === binding && when?.())
       → preventDefault + stopPropagation + run()
```

Scope is derived from focus / route / mode:

| Condition                                          | Active scopes                   |
| -------------------------------------------------- | ------------------------------- |
| Always                                             | `global`                        |
| `mode === 'file' \|\| 'file-edit'`                 | + `file-view`                   |
| Focus inside `<aside.file-sidebar>`                | + `sidebar`                     |
| `mode === 'file-edit'`                             | + `editor` (read-only entries)  |

Scopes compose; later-registered handlers don't shadow earlier ones —
conflict prevention happens at bind-time, not dispatch-time.

`shouldIgnore()` mirrors ASEPR: bail on `input`, `textarea`, `select`,
or `contenteditable` targets. The existing `?`-overlay code already
checks this — the central listener absorbs it.

### 4.5 Command palette (`Cmd/Ctrl+K`)

UI mirrors VSCode's quick-input:

```
┌──────────────────────────────────────────────────────────────┐
│ 🔍  toggle z|                                                │
├──────────────────────────────────────────────────────────────┤
│   Toggle Zen mode                                  Alt+Z     │
│     Hide nav and sidebar                                     │
│   Toggle edit mode                                 Cmd+E     │
│     Switch the current file between preview and edit         │
│   …                                                          │
└──────────────────────────────────────────────────────────────┘
   ↑↓ navigate   ↵ run   esc close
```

- Standalone Angular component, OnPush, signal-driven.
- Filter: case-insensitive substring match on `title` +
  `description` + `category`. Fuzzy ranking can come later; substring
  is enough for the current command count (~15–20).
- `Cmd/Ctrl+K` toggles open/close from anywhere except inside an
  `<input>`/`<textarea>` (palette is itself an input — closing it
  while typing is the expected behavior).
- On `Enter`, close palette → `run()` the focused command.
- A11y: `role="dialog"` with `aria-modal="true"`; combobox pattern for
  the input + listbox; focus-trap; restore focus on close.
- Visually re-uses Bootstrap modal styles already present in the help
  dialog so it inherits theming for free.

### 4.6 Help overlay extension (rebind UI)

`help-dialog.component.html` today renders `HELP_MARKDOWN` through the
doclang pipeline. We replace that with a **categorized list rendered
from the registry** so the help is auto-generated, never stale:

```
┌──────────────────────────────────────────────┐
│ Keyboard shortcuts                       [×] │
├──────────────────────────────────────────────┤
│ View                                         │
│   Toggle Zen mode      [Alt+Z]   [↺] [✎]     │
│   Toggle help          [?]       [↺] [✎]     │
│ File                                         │
│   New file             [Alt+N]   [↺] [✎]     │
│   Toggle edit mode     [Cmd+E]   [↺] [✎]     │
│ Sidebar                                      │
│   Delete entry         [Delete]  [↺] [✎]     │
│   Rename               [F2]      [↺] [✎]     │
│   Open context menu    [Shift+F10] [↺] [✎]   │
│ Editor (read-only)                           │
│   Save                 [Cmd+S]               │
│   Find                 [Cmd+F]               │
│   …                                          │
└──────────────────────────────────────────────┘
```

- `[✎]` enters capture mode for that row: focus moves to a hidden
  input, `keydown` is captured by `shortcut.bindingFromEvent(e)`, the
  result is staged. `Enter` confirms; `Esc` cancels.
- Conflicts surface inline: "Already used by **Toggle Zen mode**.
  [Override]" — overriding clears the other binding (mirrors ASEPR's
  conflict message).
- `[↺]` resets that command to its default.
- `readonly: true` rows have neither button.
- `HELP_MARKDOWN` in `help-content.ts` is **deleted**; its markdown
  styling needs are met by component CSS instead. Keeping a duplicate
  source would re-introduce the drift problem.

## 5. Migration plan

Phased so each phase is a self-contained PR with tests.

### Phase 1 — Registry plumbing
- Create `core/shortcuts/` files; types and `CommandRegistryService`.
- Implement `ShortcutService` with `bindings` signal, persistence,
  conflict detection, capture helper. Port `bindingFromEvent`,
  `keyFromCode`, `normalizeKey` verbatim from ASEPR.
- Tests (Karma + Jasmine):
  - `bindingFromEvent` for `Alt+Z`, `Option+Z` (`Ω`), `?`,
    `Cmd+E` (mac), `Ctrl+E` (other), modifier-only returns null.
  - `setBinding` rejects conflicts within overlapping scopes,
    accepts across disjoint scopes.
  - persistence round-trip via mocked `localStorage`.

### Phase 2 — Migrate existing handlers
- Register every entry in §3 except CM6 (which gets `readonly: true`
  entries pointing at the editor).
- Replace `@HostListener("document:keydown")` blocks in
  `document-shell.component.ts` and `file-sidebar.component.ts` with a
  single dispatcher in `ShortcutService` (subscribed at
  `AppComponent`).
- Keep ARIA-roving keys (`↑↓Home/End/Enter/Space/Esc` inside the
  sidebar tree) as local handlers — they're not commands.
- Existing specs (`document-shell.component.spec.ts`,
  `file-sidebar.component.spec.ts`) keep passing unchanged: they
  dispatch `KeyboardEvent`s on `document`, the new dispatcher honors
  them.

### Phase 3 — Command palette
- `command-palette.component.ts` + a global `Cmd/Ctrl+K` registration.
- Mount once in `AppComponent` template alongside the help overlay.
- Tests cover open/close, filter, keyboard navigation, run-on-Enter,
  focus restore.

### Phase 4 — Rebind UI in help overlay
- Replace markdown-driven help with registry-driven list +
  `shortcut-edit-row` capture component.
- Delete `help-content.ts` `HELP_MARKDOWN`.
- Update `CHANGELOG.md` (`[Unreleased] / Added`).
- Tests: capture confirm/cancel, conflict prompt, reset, persistence.

Each phase is independently shippable; phases 3 and 4 may be parallel.

## 6. Risks & open questions

1. **Cmd+K conflicts.** The CM6 editor doesn't bind `Cmd+K` by default
   (Grove's keymap is the lobster-standard markdown set), but
   confirming this in `extensions/hybrid-markdown.ts` is on the phase-3
   checklist. If a future extension claims it, scope precedence makes
   the editor win — that would be wrong. Mitigation: register
   `Cmd+K` in the **global** scope and let the dispatcher run *before*
   CM6 by attaching with `capture: true` on the document listener
   (matches ASEPR's `addEventListener('keydown', …, true)`).
2. **`?` collides with `Shift+/`.** `event.key === '?'` is correct on
   US/UK layouts. On layouts where `?` requires AltGr, the binding
   becomes unreachable. Acceptable v1 — the user can rebind. Document
   in the help overlay.
3. **`Delete` in the sidebar.** Today the row context lives on the
   focused row. Migrating to the registry needs the command's `run()`
   to know which entry is focused. Solution: a small `SidebarFocus`
   service exposing `focusedPath()` as a signal; sidebar commands read
   from it. This is incidental, not central — but worth calling out so
   it doesn't turn into a hidden refactor mid-implementation.
4. **`localStorage` quotas / private mode.** Wrap reads/writes in
   try/catch (ASEPR already does — port the warnings). Failure to
   persist is a soft error: the in-memory bindings still work for the
   session.
5. **Backwards compatibility with bookmarks/muscle memory.** Default
   bindings stay identical to today. `shortcutBindings` starts empty,
   so existing users are not affected on upgrade.

## 7. Acceptance criteria

- [ ] Every shortcut listed in §3 still works after migration with
      identical key, scope, and side-effects.
- [ ] `Cmd/Ctrl+K` opens a palette listing every command in the
      currently-active scopes; `Enter` runs the focused one.
- [ ] Help overlay (`?`) lists every command grouped by category,
      with current binding, edit, and reset controls. Editor entries
      are present and marked read-only.
- [ ] Rebinding persists across reloads. Resetting restores the
      default. Conflicts within overlapping scopes are blocked or
      resolved with explicit override.
- [ ] No regression in existing specs; new specs cover registry,
      shortcut service, palette, rebind row.
- [ ] `CHANGELOG.md` updated under `[Unreleased] / Added`.

## 8. Out-of-scope follow-ups

- Chord shortcuts (`g g`, `Ctrl+K Ctrl+S`).
- Per-profile binding sets ("Vim", "Obsidian").
- Server-side persistence / sync across machines.
- Command palette "recently used" sort.
- Making CM6 keymap entries actually rebindable (requires a CM6
  `keymap` facet bridge to `ShortcutService`).
- i18n for command labels.
