import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

import type {
  QuestionAnswer,
  QuestionEvent,
  QuestionPayload,
} from '@shared/types/chat';

/**
 * Historical question card — used in replay mode and in chat-history
 * embeds. Shows each question, its options with the chosen one
 * highlighted, the typed-text answer if "Type something" was used,
 * and a Cancelled badge if the user bailed.
 */
@Component({
  selector: 'grove-chat-event-question',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="card" [class.cancelled]="anyCancelled()">
      <header class="hd">
        <span class="chip">{{ event().payload.length }} question{{
          event().payload.length === 1 ? '' : 's'
        }}</span>
        @if (anyCancelled()) {
          <span class="badge-cancelled">Cancelled</span>
        }
      </header>

      @for (q of event().payload; track q.question; let i = $index) {
        <section class="q" [class.is-divider]="i > 0">
          <div class="q-head">
            @if (q.header) { <span class="q-header">⌗ {{ q.header }}</span> }
            <h4 class="q-text">{{ q.question }}</h4>
          </div>
          <ul class="opts">
            @for (opt of q.options; track opt.label) {
              <li class="opt">
                <span class="dot" [class.selected]="isChosen(q, opt.label)">
                  @if (q.multiSelect) {
                    {{ isChosen(q, opt.label) ? '☑' : '☐' }}
                  } @else {
                    {{ isChosen(q, opt.label) ? '●' : '○' }}
                  }
                </span>
                <span class="lbl" [class.selected]="isChosen(q, opt.label)">
                  {{ opt.label }}
                </span>
                @if (isChosen(q, opt.label)) {
                  <span class="chosen">← chosen</span>
                }
                <span class="desc">{{ opt.description }}</span>
              </li>
            }
            @if (typedText(q); as typed) {
              <li class="opt typed">
                <span class="dot selected">●</span>
                <span class="lbl">Other</span>
                <span class="chosen">← typed</span>
                <blockquote class="typed-body">{{ typed }}</blockquote>
              </li>
            }
          </ul>
        </section>
      }
    </article>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .card {
        background: var(--color-info-bg);
        border: 1px solid var(--color-info-border);
        border-radius: var(--radius-lg);
        padding: var(--space-4);
      }
      .card.cancelled {
        opacity: 0.7;
      }
      .hd {
        display: flex;
        gap: var(--space-2);
        align-items: center;
        margin-bottom: var(--space-3);
      }
      .chip {
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        color: var(--color-info-text);
        background: var(--color-bg-elevated);
        border-radius: var(--radius-full);
        corner-shape: round;
        padding: var(--space-1) var(--space-3);
      }
      .badge-cancelled {
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        color: var(--color-warning-text);
        background: var(--color-warning-bg);
        border-radius: var(--radius-full);
        corner-shape: round;
        padding: var(--space-1) var(--space-3);
      }
      .q.is-divider {
        border-top: 1px solid var(--color-border-muted);
        padding-top: var(--space-3);
        margin-top: var(--space-3);
      }
      .q-head {
        display: flex;
        gap: var(--space-3);
        align-items: baseline;
        margin-bottom: var(--space-2);
      }
      .q-header {
        font-size: var(--font-size-xs);
        font-family: var(--font-mono);
        color: var(--color-text-secondary);
        background: var(--color-bg-inset);
        border-radius: var(--radius-md);
        padding: 2px var(--space-2);
      }
      .q-text {
        margin: 0;
        font-size: var(--font-size-base);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-primary);
      }
      .opts {
        list-style: none;
        padding: 0;
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .opt {
        display: grid;
        grid-template-columns: auto auto 1fr auto;
        gap: var(--space-2);
        align-items: baseline;
      }
      .dot {
        color: var(--color-border-default);
        font-size: 1.2rem;
        line-height: 1;
      }
      .dot.selected {
        color: var(--color-info-icon);
      }
      .lbl {
        color: var(--color-text-secondary);
      }
      .lbl.selected {
        color: var(--color-text-primary);
        font-weight: var(--font-weight-medium);
      }
      .chosen {
        font-size: var(--font-size-xs);
        color: var(--color-info-text);
      }
      .desc {
        grid-column: 2 / -1;
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
      }
      .typed .typed-body {
        grid-column: 2 / -1;
        margin: var(--space-1) 0 0;
        padding: var(--space-2) var(--space-3);
        background: var(--color-bg-inset);
        border-left: 4px solid var(--color-info-border);
        border-radius: 0 var(--radius-md) var(--radius-md) 0;
        font-style: italic;
        color: var(--color-text-primary);
        font-size: var(--font-size-sm);
        line-height: 1.5;
      }
    `,
  ],
})
export class EventQuestionComponent {
  readonly event = input.required<QuestionEvent>();

  protected readonly anyCancelled = computed(() => {
    const a = this.event().answers;
    if (!a) return false;
    return Object.values(a).some((ans) => ans.cancelled);
  });

  protected isChosen(q: QuestionPayload, label: string): boolean {
    const a = this.answerFor(q);
    if (!a) return false;
    return a.selected?.includes(label) ?? false;
  }

  protected typedText(q: QuestionPayload): string | null {
    return this.answerFor(q)?.typedText ?? null;
  }

  private answerFor(q: QuestionPayload): QuestionAnswer | undefined {
    return this.event().answers?.[q.question];
  }
}
