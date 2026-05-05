import {
  ChangeDetectionStrategy,
  Component,
  input,
} from '@angular/core';

import type { ThinkingEvent } from '@shared/types/chat';

@Component({
  selector: 'grove-chat-event-thinking',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details class="card">
      <summary>
        <span class="dim">Thinking</span>
        <span class="meta">{{ elapsedLabel() }}</span>
      </summary>
      <p class="body">{{ event().body }}</p>
    </details>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .card {
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        padding: var(--space-2) var(--space-4);
      }
      summary {
        cursor: pointer;
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        list-style: none;
      }
      summary::marker {
        display: none;
      }
      summary::-webkit-details-marker {
        display: none;
      }
      summary::before {
        content: '▸';
        color: var(--color-text-muted);
      }
      details[open] > summary::before {
        content: '▾';
      }
      .dim {
        font-weight: var(--font-weight-medium);
      }
      .meta {
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
      }
      .body {
        margin: var(--space-2) 0 0 0;
        padding-left: var(--space-3);
        font-style: italic;
        color: var(--color-text-muted);
        font-size: var(--font-size-sm);
        line-height: 1.6;
        border-left: 2px solid var(--color-border-muted);
      }
    `,
  ],
})
export class EventThinkingComponent {
  readonly event = input.required<ThinkingEvent>();

  protected elapsedLabel(): string {
    const ms = this.event().elapsedMs;
    return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
  }
}
