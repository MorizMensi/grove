import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import type { Role } from '@shared/types/chat';

/**
 * Role-selector popover. Compact button that opens a list of roles
 * grouped Built-in / Yours, with a search filter at the top, a
 * +New role row at the bottom, and per-row hover actions
 * (Duplicate / Edit / Delete — Edit and Delete hidden for built-ins).
 *
 * Click-outside and Escape dismiss; matches theme-switcher styling.
 *
 * Inline create / edit / delete are wired through outputs so the
 * shell (role-bar / prompt-builder) can mutate the store layer.
 */
@Component({
  selector: 'grove-chat-role-selector',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="trigger"
      (click)="toggle()"
      [attr.aria-expanded]="open()"
      [attr.aria-haspopup]="'listbox'"
    >
      <span class="prefix">{{ activeRole()?.prefix || '(no prefix)' }}</span>
      <span class="role-label">{{ activeRole()?.label ?? 'Pick a role' }}</span>
      <span class="caret" aria-hidden="true">▾</span>
    </button>

    @if (open()) {
      <div class="popover" role="dialog" aria-label="Pick a role">
        <input
          #searchInput
          class="search"
          type="search"
          placeholder="Search roles…"
          [ngModel]="query()"
          (ngModelChange)="query.set($event)"
          aria-label="Filter roles"
        />

        <div class="list" role="listbox" tabindex="-1">
          @if (filteredBuiltin().length > 0) {
            <div class="group-label">Built-in</div>
            @for (r of filteredBuiltin(); track r.id) {
              <div
                class="row"
                role="option"
                [class.active]="r.id === activeRoleId()"
                [attr.aria-selected]="r.id === activeRoleId()"
              >
                <button
                  type="button"
                  class="row-pick"
                  (click)="onPick(r)"
                >
                  <span class="row-label">{{ r.label }}</span>
                  <span class="row-prefix">{{ r.prefix || '(empty)' }}</span>
                </button>
                <button
                  type="button"
                  class="row-action"
                  title="Duplicate"
                  aria-label="Duplicate role"
                  (click)="duplicate.emit(r); close()"
                >
                  <i class="bi bi-copy" aria-hidden="true"></i>
                </button>
              </div>
            }
          }

          @if (filteredUser().length > 0) {
            <div class="group-label">Yours</div>
            @for (r of filteredUser(); track r.id) {
              <div
                class="row"
                role="option"
                [class.active]="r.id === activeRoleId()"
                [attr.aria-selected]="r.id === activeRoleId()"
              >
                <button
                  type="button"
                  class="row-pick"
                  (click)="onPick(r)"
                >
                  <span class="row-label">{{ r.label }}</span>
                  <span class="row-prefix">{{ r.prefix || '(empty)' }}</span>
                </button>
                <button
                  type="button"
                  class="row-action"
                  title="Edit"
                  aria-label="Edit role"
                  (click)="edit.emit(r); close()"
                >
                  <i class="bi bi-pencil" aria-hidden="true"></i>
                </button>
                <button
                  type="button"
                  class="row-action danger"
                  title="Delete"
                  aria-label="Delete role"
                  (click)="onDelete(r)"
                >
                  <i class="bi bi-trash" aria-hidden="true"></i>
                </button>
              </div>
            }
          }

          @if (filteredBuiltin().length === 0 && filteredUser().length === 0) {
            <div class="empty">No roles match "{{ query() }}".</div>
          }
        </div>

        <div class="footer">
          <button
            type="button"
            class="footer-btn"
            (click)="newRole.emit(); close()"
          >
            <i class="bi bi-plus-lg" aria-hidden="true"></i>
            New role
          </button>
          <button
            type="button"
            class="footer-btn"
            (click)="saveCurrent.emit(); close()"
            [title]="'Promote current canvas + mode + tools to a new user role'"
          >
            <i class="bi bi-bookmark-plus" aria-hidden="true"></i>
            Save current as role…
          </button>
        </div>
      </div>
    }
  `,
  styles: [
    `
      :host {
        position: relative;
        display: inline-flex;
      }

      .trigger {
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
        color: var(--color-text-primary);
      }
      .trigger:hover {
        border-color: var(--color-border-strong);
      }
      .trigger:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .trigger[aria-expanded='true'] {
        border-color: var(--color-border-strong);
      }
      .prefix {
        font-family: var(--font-mono);
        color: var(--color-text-link);
      }
      .role-label {
        color: var(--color-text-secondary);
        font-weight: var(--font-weight-medium);
      }
      .caret {
        color: var(--color-text-muted);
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
        max-height: 70vh;
        display: flex;
        flex-direction: column;
        padding: var(--space-2);
      }

      .search {
        appearance: none;
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        margin-bottom: var(--space-2);
        font-size: var(--font-size-sm);
        color: var(--color-text-primary);
      }
      .search:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }

      .list {
        overflow-y: auto;
        max-height: 50vh;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
      }

      .group-label {
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
        padding: var(--space-2) var(--space-3) var(--space-1);
      }

      .row {
        display: grid;
        grid-template-columns: 1fr auto auto;
        align-items: stretch;
        border-radius: var(--radius-md);
      }
      .row:hover {
        background: var(--color-bg-hover);
      }
      .row.active {
        background: var(--color-bg-active-item);
      }

      .row-pick {
        appearance: none;
        background: transparent;
        border: 0;
        text-align: left;
        padding: var(--space-2) var(--space-3);
        cursor: pointer;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--space-1);
        color: inherit;
      }
      .row-pick:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: -2px;
        border-radius: var(--radius-md);
      }

      .row-label {
        font-weight: var(--font-weight-medium);
        color: var(--color-text-primary);
        font-size: var(--font-size-sm);
      }
      .row-prefix {
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
      }

      .row-action {
        appearance: none;
        background: transparent;
        border: 0;
        padding: 0 var(--space-2);
        cursor: pointer;
        color: var(--color-text-muted);
        opacity: 0;
        transition: opacity var(--transition-fast);
      }
      .row-action:focus-visible,
      .row:hover .row-action {
        opacity: 1;
      }
      .row-action:hover {
        color: var(--color-text-primary);
      }
      .row-action.danger:hover {
        color: var(--color-error-icon);
      }
      .row-action:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: -2px;
        border-radius: var(--radius-sm);
      }

      .empty {
        padding: var(--space-3);
        font-size: var(--font-size-sm);
        color: var(--color-text-muted);
      }

      .footer {
        border-top: 1px solid var(--color-border-default);
        margin-top: var(--space-2);
        padding-top: var(--space-2);
        display: flex;
        flex-direction: column;
      }
      .footer-btn {
        appearance: none;
        background: transparent;
        border: 0;
        font-size: var(--font-size-sm);
        color: var(--color-text-link);
        cursor: pointer;
        padding: var(--space-2) var(--space-3);
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        text-align: left;
        border-radius: var(--radius-md);
      }
      .footer-btn:hover {
        background: var(--color-bg-hover);
      }
      .footer-btn:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: -2px;
      }
    `,
  ],
})
export class RoleSelectorComponent {
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly roles = input.required<readonly Role[]>();
  readonly activeRoleId = input.required<string>();

  readonly pick = output<Role>();
  readonly newRole = output<void>();
  readonly edit = output<Role>();
  readonly duplicate = output<Role>();
  readonly remove = output<Role>();
  /** "Save current canvas + mode + tools as a new role…" */
  readonly saveCurrent = output<void>();

  protected readonly open = signal(false);
  protected readonly query = signal('');

  protected readonly activeRole = computed(() =>
    this.roles().find((r) => r.id === this.activeRoleId()) ?? null,
  );

  private readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (q === '') return this.roles();
    return this.roles().filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.prefix.toLowerCase().includes(q),
    );
  });

  protected readonly filteredBuiltin = computed(() =>
    this.filtered().filter((r) => r.builtin),
  );
  protected readonly filteredUser = computed(() =>
    this.filtered().filter((r) => !r.builtin),
  );

  protected toggle(): void {
    this.open.update((v) => !v);
    if (!this.open()) this.query.set('');
  }

  protected close(): void {
    this.open.set(false);
    this.query.set('');
  }

  protected onPick(role: Role): void {
    this.pick.emit(role);
    this.close();
  }

  protected onDelete(role: Role): void {
    this.remove.emit(role);
    /* Don't close: deleting one of several is a quick succession. */
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open()) this.close();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.open()) return;
    const target = event.target as Node | null;
    if (target && !this.hostRef.nativeElement.contains(target)) {
      this.close();
    }
  }
}
