/**
 * Source of truth for the keyboard-shortcut overlay.
 *
 * Update whenever a shortcut is added, removed, or rebound. The overlay
 * renders this through the `md-node` doclang pipeline so styling matches
 * the rest of the wiki (tables, headings, inline code, etc.).
 */
export const HELP_MARKDOWN = `# Keyboard shortcuts

## Anywhere

| Shortcut | Action |
|---|---|
| **?** | Show this help |
| **Option+Z** / **Alt+Z** | Toggle Zen mode (hides nav and sidebar) |
| **Cmd+E** / **Ctrl+E** | Toggle edit mode |
| **Alt+N** | New file in the active folder |

## Sidebar (when an entry has focus)

| Shortcut | Action |
|---|---|
| **Delete** | Delete entry (with confirmation) |
| **F2** | Rename (coming soon) |
| **Shift+F10** | Open the row's context menu |

## Editor (when editing)

| Shortcut | Action |
|---|---|
| **Cmd+S** / **Ctrl+S** | Save |
| **Esc** | Exit edit mode |
| **Cmd+F** / **Ctrl+F** | Find |
| **Cmd+Z** / **Ctrl+Z** | Undo |
| **Cmd+Shift+Z** / **Ctrl+Shift+Z** | Redo |
| **Tab** / **Shift+Tab** | Indent / outdent |
`;
