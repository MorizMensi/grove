import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';

import type { PermissionMode, Role } from '@shared/types/chat';

import { CwdPickerComponent } from './cwd-picker.component';
import { ModePickerComponent } from './mode-picker.component';
import { RoleSelectorComponent } from './role-selector.component';
import { ToolsEditorComponent } from './tools-editor.component';

/**
 * Role bar — composes four picker atoms into the canvas-top row.
 *
 *   [role-selector]   [cwd-picker]   [mode-picker]   [⚙ advanced]
 *
 * The gear toggles the tools-editor (an advanced override panel).
 * Mode and tools are sticky-after-touch on top of the role's
 * defaults — once the user has overridden either, switching role
 * does not clobber the choice. The shell owns the sticky flags;
 * the role-bar just renders them and surfaces user intent through
 * outputs.
 *
 * Atom-isolation: this shell imports only siblings inside
 * prompt-atoms/. It does not reach into prompt-builder/ or
 * run-atoms/.
 */
@Component({
  selector: 'grove-chat-role-bar',
  standalone: true,
  imports: [
    RoleSelectorComponent,
    CwdPickerComponent,
    ModePickerComponent,
    ToolsEditorComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="bar">
      <div class="cell">
        <label class="dim">Role</label>
        <grove-chat-role-selector
          [roles]="roles()"
          [activeRoleId]="activeRoleId()"
          (pick)="roleChange.emit($event)"
          (newRole)="newRole.emit()"
          (edit)="editRole.emit($event)"
          (duplicate)="duplicateRole.emit($event)"
          (remove)="removeRole.emit($event)"
          (saveCurrent)="saveCurrent.emit()"
        ></grove-chat-role-selector>
      </div>

      <div class="cell">
        <label class="dim">cwd</label>
        <grove-chat-cwd-picker
          [cwd]="cwd()"
          [cwds]="cwds()"
          (cwdChange)="cwdChange.emit($event)"
        ></grove-chat-cwd-picker>
      </div>

      <div class="cell">
        <label class="dim">Mode</label>
        <grove-chat-mode-picker
          [mode]="mode()"
          [overridden]="modeOverridden()"
          (modeChange)="modeChange.emit($event)"
        ></grove-chat-mode-picker>
      </div>

      <div class="cell tail">
        <button
          type="button"
          class="advanced-toggle"
          [class.active]="advancedOpen() || toolsOverridden()"
          [attr.aria-expanded]="advancedOpen()"
          [attr.aria-controls]="advancedId"
          (click)="toggleAdvanced()"
          [title]="
            advancedOpen() ? 'Hide tools editor' : 'Show tools editor'
          "
        >
          <i class="bi bi-sliders" aria-hidden="true"></i>
          <span class="hide-narrow">Tools</span>
          @if (toolsOverridden()) {
            <span class="dot" aria-label="overridden"></span>
          }
        </button>
      </div>
    </div>

    @if (advancedOpen()) {
      <div [id]="advancedId" class="advanced">
        <grove-chat-tools-editor
          [selected]="tools()"
          [overridden]="toolsOverridden()"
          (toolsChange)="toolsChange.emit($event)"
        ></grove-chat-tools-editor>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .bar {
        display: grid;
        grid-template-columns: minmax(0, auto) auto auto auto;
        gap: var(--space-4);
        align-items: end;
        padding: var(--space-3) var(--space-4);
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
      }
      @media (max-width: 1024px) {
        .bar {
          grid-template-columns: 1fr;
          align-items: stretch;
        }
        .tail {
          justify-self: end;
        }
      }
      .cell {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
      }
      .tail {
        align-self: end;
      }

      label.dim {
        display: block;
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }

      .advanced-toggle {
        appearance: none;
        background: transparent;
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
      }
      .advanced-toggle:hover {
        border-color: var(--color-border-strong);
        color: var(--color-text-primary);
      }
      .advanced-toggle:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .advanced-toggle.active {
        background: var(--color-bg-active-item);
        color: var(--color-text-link);
        border-color: var(--color-border-focus);
      }
      .dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        corner-shape: round;
        background: var(--color-warning-icon);
      }
      @media (max-width: 600px) {
        .hide-narrow {
          display: none;
        }
      }

      .advanced {
        margin-top: var(--space-2);
        padding: var(--space-3) var(--space-4);
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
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
  readonly tools = input<readonly string[]>([]);
  readonly toolsOverridden = input<boolean>(false);

  readonly roleChange = output<Role>();
  readonly modeChange = output<PermissionMode>();
  readonly cwdChange = output<string>();
  readonly toolsChange = output<readonly string[]>();
  readonly newRole = output<void>();
  readonly editRole = output<Role>();
  readonly duplicateRole = output<Role>();
  readonly removeRole = output<Role>();
  /** "Save current canvas + mode + tools as a new user role". */
  readonly saveCurrent = output<void>();

  protected readonly advancedOpen = signal(false);
  protected readonly advancedId = `chat-role-bar-advanced-${++advancedCounter}`;

  protected readonly activeRole = computed(
    () => this.roles().find((r) => r.id === this.activeRoleId()) ?? null,
  );

  protected toggleAdvanced(): void {
    this.advancedOpen.update((v) => !v);
  }
}

let advancedCounter = 0;
