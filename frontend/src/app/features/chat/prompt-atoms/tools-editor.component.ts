import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';

/**
 * Read-only tools that never mutate disk or remote state. Selecting
 * any of these is "safe by default".
 */
const READ_ONLY_TOOLS: readonly string[] = [
  'Read',
  'Grep',
  'Glob',
  'WebFetch',
  'WebSearch',
  'mcp__grove-ask__ask_user',
];

/** Common mutating-tool list. Bash(*) is split for granularity. */
const MUTATING_TOOLS: readonly string[] = [
  'Edit',
  'Write',
  'MultiEdit',
  'Bash',
  'Bash(git:*)',
  'Bash(npm test:*)',
  'Bash(npm run build:*)',
];

/**
 * Tools-editor — chip multi-select. Splits the chip grid into a
 * Read-only row and a Mutating row so the user sees at a glance
 * whether their selection is safe or not. Selected chips are
 * filled (--color-bg-active-item, check icon); unselected are
 * outlined.
 *
 * Sticky-after-touch is enforced by the parent (role-bar) so
 * switching roles does not clobber an explicit toggle.
 */
@Component({
  selector: 'grove-chat-tools-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="editor">
      <div class="row">
        <span class="row-label">Read-only</span>
        <div class="chips">
          @for (t of readOnlyTools; track t) {
            <button
              type="button"
              class="chip"
              [class.selected]="selectedSet().has(t)"
              [attr.aria-pressed]="selectedSet().has(t)"
              (click)="toggle(t)"
            >
              @if (selectedSet().has(t)) {
                <i class="bi bi-check-lg" aria-hidden="true"></i>
              }
              <span>{{ t }}</span>
            </button>
          }
        </div>
      </div>
      <div class="row">
        <span class="row-label danger">Mutating</span>
        <div class="chips">
          @for (t of mutatingTools; track t) {
            <button
              type="button"
              class="chip"
              [class.selected]="selectedSet().has(t)"
              [attr.aria-pressed]="selectedSet().has(t)"
              (click)="toggle(t)"
            >
              @if (selectedSet().has(t)) {
                <i class="bi bi-check-lg" aria-hidden="true"></i>
              }
              <span>{{ t }}</span>
            </button>
          }
        </div>
      </div>
      @if (extraSelected().length > 0) {
        <div class="row">
          <span class="row-label">Custom</span>
          <div class="chips">
            @for (t of extraSelected(); track t) {
              <button
                type="button"
                class="chip selected"
                [attr.aria-pressed]="true"
                (click)="toggle(t)"
              >
                <i class="bi bi-check-lg" aria-hidden="true"></i>
                <span>{{ t }}</span>
              </button>
            }
          </div>
        </div>
      }
      @if (overridden()) {
        <div class="footnote">
          <i class="bi bi-asterisk" aria-hidden="true"></i>
          Tools list overridden — switching role won't clobber it.
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .editor {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .row {
        display: grid;
        grid-template-columns: 7rem 1fr;
        gap: var(--space-3);
        align-items: start;
      }
      .row-label {
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        padding-top: 6px;
      }
      .row-label.danger {
        color: var(--color-error-text);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1);
      }
      .chip {
        appearance: none;
        background: transparent;
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-full);
        corner-shape: round;
        padding: var(--space-1) var(--space-3);
        font-size: var(--font-size-xs);
        font-family: var(--font-mono);
        color: var(--color-text-secondary);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
        transition: background-color var(--transition-fast),
          border-color var(--transition-fast),
          color var(--transition-fast);
      }
      .chip:hover {
        border-color: var(--color-border-strong);
        color: var(--color-text-primary);
      }
      .chip:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .chip.selected {
        background: var(--color-bg-active-item);
        color: var(--color-text-link);
        border-color: var(--color-border-focus);
        font-weight: var(--font-weight-medium);
      }
      .chip i {
        font-size: 0.85em;
      }
      .footnote {
        font-size: var(--font-size-xs);
        color: var(--color-warning-text);
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
      }
    `,
  ],
})
export class ToolsEditorComponent {
  readonly selected = input.required<readonly string[]>();
  readonly overridden = input<boolean>(false);

  readonly toolsChange = output<readonly string[]>();

  protected readonly readOnlyTools = READ_ONLY_TOOLS;
  protected readonly mutatingTools = MUTATING_TOOLS;

  protected readonly selectedSet = computed(() => new Set(this.selected()));

  /**
   * Tools that the role expects but aren't in our standard rows.
   * Surface them in a third row so a custom Bash(custom:*) entry
   * doesn't silently disappear when the role is shown.
   */
  protected readonly extraSelected = computed(() => {
    const known = new Set([...READ_ONLY_TOOLS, ...MUTATING_TOOLS]);
    return this.selected().filter((t) => !known.has(t));
  });

  protected toggle(tool: string): void {
    const current = this.selected();
    const has = current.includes(tool);
    const next = has
      ? current.filter((t) => t !== tool)
      : [...current, tool];
    this.toolsChange.emit(next);
  }
}
