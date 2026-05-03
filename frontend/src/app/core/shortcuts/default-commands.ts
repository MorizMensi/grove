import type { Command } from './command';

/**
 * Static read-only catalog entries — keys whose actual handler lives
 * elsewhere (CodeMirror's keymap for the editor, the focused sidebar
 * row's `(keydown)` for delete/rename/context-menu) but that we want
 * the help overlay and command palette to advertise so users can
 * discover and (eventually) rebind them.
 *
 * `readonly: true` disables the inline rebind UI; `run` is a no-op
 * because the binding fires via the original component-local handler.
 * Promoting any of these to a real command means wiring the component
 * to read state via DI and removing the `readonly` flag.
 */
export const READONLY_COMMANDS: readonly Command[] = [
  // ---------- Sidebar (active when a row has focus) ----------
  {
    id: 'sidebar.delete',
    title: 'Delete entry',
    description: 'When a sidebar row has focus',
    category: 'Sidebar',
    scopes: ['sidebar'],
    defaultBinding: 'Delete',
    readonly: true,
    run: () => undefined,
  },
  {
    id: 'sidebar.rename',
    title: 'Rename entry',
    description: 'When a sidebar row has focus (placeholder; not implemented yet)',
    category: 'Sidebar',
    scopes: ['sidebar'],
    defaultBinding: 'F2',
    readonly: true,
    run: () => undefined,
  },
  {
    id: 'sidebar.contextMenu',
    title: 'Open context menu',
    description: "Open the focused row's context menu",
    category: 'Sidebar',
    scopes: ['sidebar'],
    defaultBinding: 'Shift+F10',
    readonly: true,
    run: () => undefined,
  },

  // ---------- Editor (CodeMirror keymap) ----------
  {
    id: 'editor.save',
    title: 'Save',
    description: 'Save the current file',
    category: 'Editor',
    scopes: ['editor'],
    defaultBinding: 'Mod+S',
    readonly: true,
    run: () => undefined,
  },
  {
    id: 'editor.exit',
    title: 'Exit edit mode',
    description: 'Leave editing and return to preview',
    category: 'Editor',
    scopes: ['editor'],
    defaultBinding: 'Esc',
    readonly: true,
    run: () => undefined,
  },
  {
    id: 'editor.find',
    title: 'Find in file',
    category: 'Editor',
    scopes: ['editor'],
    defaultBinding: 'Mod+F',
    readonly: true,
    run: () => undefined,
  },
  {
    id: 'editor.undo',
    title: 'Undo',
    category: 'Editor',
    scopes: ['editor'],
    defaultBinding: 'Mod+Z',
    readonly: true,
    run: () => undefined,
  },
  {
    id: 'editor.redo',
    title: 'Redo',
    category: 'Editor',
    scopes: ['editor'],
    defaultBinding: 'Mod+Shift+Z',
    readonly: true,
    run: () => undefined,
  },
  {
    id: 'editor.indent',
    title: 'Indent',
    category: 'Editor',
    scopes: ['editor'],
    defaultBinding: 'Tab',
    readonly: true,
    run: () => undefined,
  },
  {
    id: 'editor.outdent',
    title: 'Outdent',
    category: 'Editor',
    scopes: ['editor'],
    defaultBinding: 'Shift+Tab',
    readonly: true,
    run: () => undefined,
  },
];
