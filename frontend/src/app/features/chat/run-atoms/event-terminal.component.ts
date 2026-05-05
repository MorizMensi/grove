import {
  ChangeDetectionStrategy,
  Component,
  input,
} from '@angular/core';

import type { StatusTerminalEvent } from '@shared/types/chat';

@Component({
  selector: 'grove-chat-event-terminal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="card" [attr.data-status]="event().status">
      <span class="icon" aria-hidden="true">{{ icon() }}</span>
      <span class="msg">{{ event().message }}</span>
    </article>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .card {
        display: flex;
        gap: var(--space-3);
        align-items: center;
        padding: var(--space-3) var(--space-4);
        border: 1px solid;
        border-radius: var(--radius-lg);
        font-size: var(--font-size-sm);
      }
      .card[data-status='aborted'],
      .card[data-status='timeout'] {
        background: var(--color-warning-bg);
        border-color: var(--color-warning-border);
        color: var(--color-warning-text);
      }
      .card[data-status='error'] {
        background: var(--color-error-bg);
        border-color: var(--color-error-border);
        color: var(--color-error-text);
      }
      .icon {
        font-weight: var(--font-weight-semibold);
      }
      .msg {
        font-family: var(--font-mono);
      }
    `,
  ],
})
export class EventTerminalComponent {
  readonly event = input.required<StatusTerminalEvent>();
  protected icon(): string {
    return this.event().status === 'error' ? '✕' : '⏸';
  }
}
