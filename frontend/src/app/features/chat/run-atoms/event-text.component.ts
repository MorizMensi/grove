import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

import type { TextEvent } from '@shared/types/chat';

/**
 * Streaming assistant text. v1 renders the markdown as preformatted
 * text with very light formatting (headings + paragraphs). The full
 * doclang pipeline integration is left for the wiring pass — this
 * component will swap to `<grove-doclang-render [markdown]="…">`.
 */
@Component({
  selector: 'grove-chat-event-text',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article
      class="card"
      [attr.aria-live]="event().streaming ? 'polite' : null"
    >
      <div class="body">
        @for (block of blocks(); track $index) {
          @switch (block.kind) {
            @case ('h2') {
              <h3 class="md-h2">{{ block.text }}</h3>
            }
            @case ('h3') {
              <h4 class="md-h3">{{ block.text }}</h4>
            }
            @default {
              <p class="md-p">{{ block.text }}</p>
            }
          }
        }
        @if (event().streaming) {
          <span class="caret" aria-hidden="true">▍</span>
        }
      </div>
    </article>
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
        padding: var(--space-4);
      }
      .body {
        font-size: var(--font-size-base);
        line-height: var(--line-height-normal);
        color: var(--color-text-primary);
      }
      .md-p {
        margin: 0 0 var(--space-3) 0;
      }
      .md-p:last-child {
        margin-bottom: 0;
      }
      .md-h2,
      .md-h3 {
        margin: var(--space-3) 0 var(--space-2);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-heading);
      }
      .md-h2 {
        font-size: var(--font-size-xl);
      }
      .md-h3 {
        font-size: var(--font-size-lg);
      }
      .caret {
        display: inline-block;
        width: 1ch;
        color: var(--color-text-link);
        animation: blink 2s steps(2, end) infinite;
      }
      @keyframes blink {
        from {
          opacity: 1;
        }
        50% {
          opacity: 0;
        }
        to {
          opacity: 1;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .caret {
          animation: none;
        }
      }
    `,
  ],
})
export class EventTextComponent {
  readonly event = input.required<TextEvent>();

  /** Quick-and-dirty markdown splitter for the demo. Swap for doclang later. */
  protected readonly blocks = computed(() => {
    return this.event()
      .body.split(/\n\n+/)
      .map((para) => para.trim())
      .filter(Boolean)
      .map((para) => {
        if (para.startsWith('## ')) return { kind: 'h2' as const, text: para.slice(3) };
        if (para.startsWith('### ')) return { kind: 'h3' as const, text: para.slice(4) };
        return { kind: 'p' as const, text: para };
      });
  });
}
