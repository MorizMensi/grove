import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';

import type { PermissionMode } from '@shared/types/chat';

const MODES: readonly PermissionMode[] = [
  'default',
  'acceptEdits',
  'plan',
  'bypassPermissions',
];

const MODE_LABELS: Record<PermissionMode, string> = {
  default: 'default',
  acceptEdits: 'acceptEdits',
  plan: 'plan',
  bypassPermissions: 'bypass',
};

const MODE_TITLES: Record<PermissionMode, string> = {
  default: 'Standard permission prompts.',
  acceptEdits: 'Auto-accept Edit/Write tools, prompt for everything else.',
  plan: 'Read-only planning; no Edit/Write/Bash.',
  bypassPermissions: 'Skip every permission prompt. Use with care.',
};

/**
 * Permission-mode segmented control. Four-way pill row whose
 * selected segment auto-fills from the active role's `mode`. Once
 * the user clicks a different mode, the parent flips a sticky
 * "overridden" flag and we render a tiny `*` next to the active
 * label so the user can see at a glance that their choice has
 * taken precedence over the role default.
 *
 * Sticky-after-touch is enforced by the parent (role-bar): switching
 * roles should not clobber an explicit user choice.
 */
@Component({
  selector: 'grove-chat-mode-picker',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="segmented" role="radiogroup" aria-label="Permission mode">
      @for (m of allModes; track m) {
        <button
          type="button"
          role="radio"
          class="pill"
          [class.active]="mode() === m"
          [attr.aria-checked]="mode() === m"
          [title]="modeTitle(m)"
          (click)="modeChange.emit(m)"
        >
          {{ modeLabel(m) }}@if (overridden() && mode() === m) {
            <span class="override" aria-label="overridden">*</span>
          }
        </button>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
      }
      .segmented {
        display: inline-flex;
        gap: var(--space-1);
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-full);
        corner-shape: round;
        padding: 2px;
      }
      .pill {
        appearance: none;
        background: transparent;
        border: 0;
        padding: var(--space-1) var(--space-3);
        border-radius: var(--radius-full);
        corner-shape: round;
        font-size: var(--font-size-xs);
        color: var(--color-text-secondary);
        cursor: pointer;
        font-family: var(--font-mono);
        transition: background-color var(--transition-fast),
          color var(--transition-fast);
      }
      .pill:hover {
        color: var(--color-text-primary);
      }
      .pill.active {
        background: var(--color-bg-active-item);
        color: var(--color-text-link);
        font-weight: var(--font-weight-medium);
      }
      .pill:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .override {
        margin-left: var(--space-1);
        color: var(--color-warning-icon);
      }
    `,
  ],
})
export class ModePickerComponent {
  readonly mode = input.required<PermissionMode>();
  readonly overridden = input<boolean>(false);

  readonly modeChange = output<PermissionMode>();

  protected readonly allModes = MODES;

  protected modeLabel(m: PermissionMode): string {
    return MODE_LABELS[m];
  }

  protected modeTitle(m: PermissionMode): string {
    return MODE_TITLES[m];
  }
}
