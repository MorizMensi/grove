import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';

import type { ChatSessionSummary, RunStatus } from '@shared/types/chat';

const STATUS_LABEL: Record<RunStatus, string> = {
  spawned: 'Pending',
  running: 'Running',
  done: 'Done',
  aborted: 'Aborted',
  timeout: 'Timeout',
  error: 'Error',
};

@Component({
  selector: 'grove-chat-session-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <aside class="rail" [attr.aria-label]="'Sessions'">
      <header class="rail-hd">
        <h3 class="title">Sessions</h3>
      </header>
      <button type="button" class="new-run" (click)="newRun.emit()">
        <span aria-hidden="true">＋</span>
        <span>New run</span>
      </button>
      <ul class="rows">
        @for (s of sessions(); track s.id) {
          <li>
            <button
              type="button"
              class="row"
              [class.active]="s.id === activeId()"
              [attr.data-status]="s.header.status"
              (click)="select.emit(s.id)"
            >
              <span class="dot" aria-hidden="true">●</span>
              <span class="role">{{ s.header.role }}</span>
              <span class="status">{{ statusLabel(s.header.status) }}</span>
              <span class="when">{{ relative(s.header.startedAt) }}</span>
              <span class="cwd">{{ basename(s.header.cwd) }}</span>
            </button>
          </li>
        }
        @if (sessions().length === 0) {
          <li class="empty">No sessions yet.</li>
        }
      </ul>
    </aside>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .rail {
        background: var(--color-bg-sidebar);
        border-right: 1px solid var(--color-border-default);
        height: 100%;
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .rail-hd {
        padding: var(--space-3) var(--space-4) var(--space-2);
      }
      .title {
        margin: 0;
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }
      .new-run {
        appearance: none;
        margin: 0 var(--space-3);
        background: var(--color-bg-emphasis);
        color: var(--color-text-on-emphasis);
        border: 0;
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
      }
      .new-run:hover {
        filter: brightness(0.92);
      }
      .rows {
        list-style: none;
        margin: var(--space-3) 0 0 0;
        padding: 0;
        overflow-y: auto;
      }
      .row {
        appearance: none;
        background: transparent;
        border: 0;
        border-left: 2px solid transparent;
        width: 100%;
        text-align: left;
        padding: var(--space-2) var(--space-4);
        cursor: pointer;
        display: grid;
        grid-template-columns: auto 1fr auto;
        grid-template-rows: auto auto;
        column-gap: var(--space-2);
        row-gap: 2px;
        align-items: center;
      }
      .row:hover {
        background: var(--color-bg-hover);
      }
      .row.active {
        background: var(--color-bg-active-item);
        border-left-color: var(--color-border-focus);
      }
      .dot {
        grid-row: 1 / span 2;
        font-size: 0.7rem;
      }
      .row[data-status='running'] .dot {
        color: var(--color-info-icon);
      }
      .row[data-status='done'] .dot {
        color: var(--color-success-icon);
      }
      .row[data-status='aborted'] .dot,
      .row[data-status='timeout'] .dot {
        color: var(--color-warning-icon);
      }
      .row[data-status='error'] .dot {
        color: var(--color-error-icon);
      }
      .role {
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        color: var(--color-text-primary);
      }
      .row.active .role {
        color: var(--color-text-link);
      }
      .status {
        font-size: var(--font-size-xs);
        color: var(--color-text-secondary);
        font-family: var(--font-mono);
      }
      .when {
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
      }
      .cwd {
        grid-column: 2 / span 2;
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .empty {
        padding: var(--space-3);
        font-size: var(--font-size-sm);
        color: var(--color-text-muted);
      }
    `,
  ],
})
export class SessionListComponent {
  readonly sessions = input.required<readonly ChatSessionSummary[]>();
  readonly activeId = input<string | null>(null);

  readonly select = output<string>();
  readonly newRun = output<void>();

  protected statusLabel(s: RunStatus): string {
    return STATUS_LABEL[s];
  }

  protected basename(p: string): string {
    const parts = p.split('/').filter(Boolean);
    return parts.length === 0 ? p : '~/.../'.concat(parts[parts.length - 1]);
  }

  protected relative(iso: string): string {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) return iso;
    const now = Date.parse('2026-05-05T12:25:00Z'); /* deterministic for the demo */
    const diff = Math.max(0, Math.round((now - t) / 60000));
    if (diff < 1) return 'just now';
    if (diff < 60) return `${diff}m ago`;
    const hours = Math.round(diff / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    return `${days}d ago`;
  }
}
