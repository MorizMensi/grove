import {
  ChangeDetectionStrategy,
  Component,
  input,
} from '@angular/core';

import { CostLineComponent } from '../shared-atoms/cost-line.component';
import type { ResultEvent } from '@shared/types/chat';

@Component({
  selector: 'grove-chat-event-result',
  standalone: true,
  imports: [CostLineComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="card">
      <header class="hd">
        <span class="icon" aria-hidden="true">✓</span>
        <span class="title">Result</span>
        <grove-chat-cost-line
          [costUsd]="event().costUsd"
          [tokensIn]="event().tokensIn"
          [tokensOut]="event().tokensOut"
        ></grove-chat-cost-line>
      </header>
      <p class="body">{{ event().body }}</p>
    </article>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .card {
        background: var(--color-bg-surface);
        border: 1px solid var(--color-success-border);
        border-radius: var(--radius-lg);
        padding: var(--space-3) var(--space-4);
      }
      .hd {
        display: flex;
        align-items: center;
        gap: var(--space-3);
      }
      .icon {
        color: var(--color-success-icon);
        font-weight: var(--font-weight-semibold);
      }
      .title {
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-heading);
      }
      grove-chat-cost-line {
        margin-left: auto;
      }
      .body {
        margin: var(--space-2) 0 0 0;
        color: var(--color-text-primary);
        font-size: var(--font-size-sm);
        line-height: 1.6;
      }
    `,
  ],
})
export class EventResultComponent {
  readonly event = input.required<ResultEvent>();
}
