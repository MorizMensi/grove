import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import type { PermissionMode, Role } from '@shared/types/chat';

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

/**
 * The bar above the canvas that selects role, cwd, mode, and the
 * tools-editor toggle. Mode and tools are sticky-after-touch on top
 * of the role's defaults — once the user has overridden either,
 * switching role does not clobber the choice.
 */
@Component({
  selector: 'grove-chat-role-bar',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <div class="role-block">
        <label class="dim">Role</label>
        <button
          type="button"
          class="role-button"
          (click)="rolePopoverOpen.set(!rolePopoverOpen())"
          [attr.aria-expanded]="rolePopoverOpen()"
        >
          <span class="prefix">{{ activeRole()?.prefix || '(no prefix)' }}</span>
          <span class="role-label">{{ activeRole()?.label }}</span>
          <span aria-hidden="true">▾</span>
        </button>
        @if (rolePopoverOpen()) {
          <div class="popover" role="listbox">
            <div class="group-label">Built-in</div>
            @for (r of builtinRoles(); track r.id) {
              <button
                type="button"
                class="role-row"
                (click)="onPickRole(r)"
                [class.active]="r.id === activeRoleId()"
              >
                <span class="row-label">{{ r.label }}</span>
                <span class="row-prefix">{{ r.prefix || '(empty)' }}</span>
              </button>
            }
            <div class="group-label">Yours</div>
            @for (r of userRoles(); track r.id) {
              <button
                type="button"
                class="role-row"
                (click)="onPickRole(r)"
                [class.active]="r.id === activeRoleId()"
              >
                <span class="row-label">{{ r.label }}</span>
                <span class="row-prefix">{{ r.prefix || '(empty)' }}</span>
              </button>
            }
            @if (userRoles().length === 0) {
              <div class="empty">No user roles yet.</div>
            }
            <div class="popover-footer">
              <button type="button" class="footer-btn">+ New role</button>
            </div>
          </div>
        }
      </div>

      <div class="cwd-block">
        <label class="dim">cwd</label>
        <select
          class="picker"
          [ngModel]="cwd()"
          (ngModelChange)="cwdChange.emit($event)"
        >
          @for (c of cwds(); track c) {
            <option [value]="c">{{ c }}</option>
          }
        </select>
      </div>

      <div class="mode-block">
        <label class="dim">Mode</label>
        <div class="mode-segmented" role="radiogroup" aria-label="Permission mode">
          @for (m of allModes; track m) {
            <button
              type="button"
              role="radio"
              [attr.aria-checked]="mode() === m"
              class="mode-pill"
              [class.active]="mode() === m"
              (click)="modeChange.emit(m)"
            >
              {{ modeLabel(m) }}@if (modeOverridden() && mode() === m) {
                <span class="override" aria-label="overridden">*</span>
              }
            </button>
          }
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .bar {
        display: grid;
        grid-template-columns: 1fr auto auto;
        gap: var(--space-4);
        align-items: end;
        padding: var(--space-3) var(--space-4);
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
      }

      label.dim {
        display: block;
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        margin-bottom: var(--space-1);
      }

      .role-block {
        position: relative;
      }
      .role-button {
        appearance: none;
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        font-size: var(--font-size-sm);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        max-width: 100%;
      }
      .role-button:hover {
        border-color: var(--color-border-strong);
      }
      .role-button:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .prefix {
        font-family: var(--font-mono);
        color: var(--color-text-link);
      }
      .role-label {
        color: var(--color-text-secondary);
        font-weight: var(--font-weight-medium);
      }

      .popover {
        position: absolute;
        top: calc(100% + var(--space-2));
        left: 0;
        z-index: 50;
        background: var(--color-bg-elevated);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        box-shadow: var(--shadow-lg);
        min-width: 360px;
        max-height: 60vh;
        overflow-y: auto;
        padding: var(--space-2);
      }
      .group-label {
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        padding: var(--space-2) var(--space-3) var(--space-1);
      }
      .role-row {
        appearance: none;
        background: transparent;
        border: 0;
        width: 100%;
        text-align: left;
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-md);
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--space-1);
      }
      .role-row:hover {
        background: var(--color-bg-hover);
      }
      .role-row.active {
        background: var(--color-bg-active-item);
      }
      .row-label {
        font-weight: var(--font-weight-medium);
        color: var(--color-text-primary);
      }
      .row-prefix {
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
      }
      .empty {
        padding: var(--space-3);
        font-size: var(--font-size-sm);
        color: var(--color-text-muted);
      }
      .popover-footer {
        border-top: 1px solid var(--color-border-default);
        margin-top: var(--space-2);
        padding-top: var(--space-2);
      }
      .footer-btn {
        appearance: none;
        background: transparent;
        border: 0;
        font-size: var(--font-size-sm);
        color: var(--color-text-link);
        cursor: pointer;
        padding: var(--space-1) var(--space-3);
      }

      .picker {
        appearance: none;
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        font-size: var(--font-size-sm);
        font-family: var(--font-mono);
      }
      .picker:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }

      .mode-segmented {
        display: inline-flex;
        gap: var(--space-1);
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-full);
        padding: 2px;
      }
      .mode-pill {
        appearance: none;
        background: transparent;
        border: 0;
        padding: var(--space-1) var(--space-3);
        border-radius: var(--radius-full);
        font-size: var(--font-size-xs);
        color: var(--color-text-secondary);
        cursor: pointer;
        font-family: var(--font-mono);
      }
      .mode-pill:hover {
        color: var(--color-text-primary);
      }
      .mode-pill.active {
        background: var(--color-bg-active-item);
        color: var(--color-text-link);
        font-weight: var(--font-weight-medium);
      }
      .mode-pill:focus-visible {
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
export class RoleBarComponent {
  readonly roles = input.required<readonly Role[]>();
  readonly activeRoleId = input.required<string>();
  readonly mode = input.required<PermissionMode>();
  readonly modeOverridden = input<boolean>(false);
  readonly cwd = input.required<string>();
  readonly cwds = input.required<readonly string[]>();

  readonly roleChange = output<Role>();
  readonly modeChange = output<PermissionMode>();
  readonly cwdChange = output<string>();

  protected readonly allModes = MODES;
  protected modeLabel(m: PermissionMode): string {
    return MODE_LABELS[m];
  }

  protected readonly rolePopoverOpen = signal(false);

  protected readonly activeRole = computed(() =>
    this.roles().find((r) => r.id === this.activeRoleId()) ?? null,
  );

  protected readonly builtinRoles = computed(() =>
    this.roles().filter((r) => r.builtin),
  );
  protected readonly userRoles = computed(() =>
    this.roles().filter((r) => !r.builtin),
  );

  protected onPickRole(role: Role): void {
    this.rolePopoverOpen.set(false);
    this.roleChange.emit(role);
  }
}
