/**
 * Shared types for the command registry. A `Command` is the single
 * record that backs every keyboard shortcut and every command-palette
 * entry; the registry, the dispatcher, and the help overlay all read
 * from this shape.
 */

export type CommandScope = 'global' | 'sidebar' | 'editor' | 'file-view';

export type CommandCategory =
  | 'View'
  | 'Navigation'
  | 'File'
  | 'Edit'
  | 'Sidebar'
  | 'Editor';

export interface Command {
  /** Stable id, dot-namespaced. Used as the localStorage key. */
  readonly id: string;
  /** Human-readable label shown in palette and help overlay. */
  readonly title: string;
  /** One-line description shown under the title in palette. */
  readonly description?: string;
  /** Category heading in help overlay. */
  readonly category: CommandCategory;
  /** Where this command is active. Empty array means everywhere. */
  readonly scopes: readonly CommandScope[];
  /** Default keyboard binding, or null if palette-only. */
  readonly defaultBinding: string | null;
  /** Optional readiness predicate. Called on keydown and on palette open. */
  readonly when?: () => boolean;
  /** Marks bindings owned by CodeMirror — shown but not rebindable here. */
  readonly readonly?: boolean;
  /**
   * When true, the global dispatcher fires this command even if focus is
   * inside an editable target (input/textarea/contenteditable). Reserved
   * for app-level toggles like Cmd+E that must work from inside the
   * editor itself.
   */
  readonly escapesEditableTargets?: boolean;
  /** The thing that runs. */
  readonly run: () => void | Promise<void>;
}
