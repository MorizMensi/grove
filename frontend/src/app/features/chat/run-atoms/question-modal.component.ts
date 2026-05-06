import {
  ChangeDetectionStrategy,
  Component,
  computed,
  HostListener,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ModalComponent } from '../../../shared/modal/modal.component';
import type {
  AskUserOutput,
  QuestionEvent,
  QuestionPayload,
} from '@shared/types/chat';

interface CardState {
  /** chosen labels (single-select length ≤ 1; multi-select unbounded) */
  selected: ReadonlySet<string>;
  /** "Type something" textarea content; null when not used */
  typed: string;
  /** whether the user has explicitly enabled the "Type something" path */
  typeOptionActive: boolean;
}

@Component({
  selector: 'grove-chat-question-modal',
  standalone: true,
  imports: [FormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <grove-modal
      [label]="event().payload.length + ' question' + (event().payload.length === 1 ? '' : 's')"
      verticalAlign="center"
      style="--modal-width: min(960px, calc(100% - 2rem));"
      (closed)="cancel.emit()"
    >
      <div class="qm">
        <header class="hd">
          <span class="chip">{{ event().payload.length }} question{{
            event().payload.length === 1 ? '' : 's'
          }}</span>
          <span class="sid">session {{ sessionShort() }}</span>
          <button type="button" class="close" (click)="cancel.emit()" aria-label="Close">
            ×
          </button>
        </header>

        <div class="body">
          @for (q of event().payload; track q.question; let i = $index) {
            <div class="grid">
              <section
                class="card"
                role="group"
                [attr.aria-label]="
                  event().payload.length > 1
                    ? 'Question ' + (i + 1) + ' of ' + event().payload.length + ': ' + q.question
                    : q.question
                "
                [class.standalone]="event().payload.length === 1"
              >
                <div class="card-head">
                  <span class="q-header" aria-hidden="true">⌗ {{ q.header }}</span>
                  <h4 class="q-text">{{ q.question }}</h4>
                </div>
                <ul class="opts" [attr.role]="q.multiSelect ? null : 'radiogroup'">
                  @for (opt of q.options; track opt.label; let j = $index) {
                    <li>
                      <button
                        type="button"
                        class="opt"
                        [class.selected]="isSelected(i, opt.label)"
                        [attr.role]="q.multiSelect ? 'checkbox' : 'radio'"
                        [attr.aria-checked]="isSelected(i, opt.label)"
                        (click)="onToggle(i, opt.label, q.multiSelect)"
                        (focus)="onPreview(i, opt.preview)"
                      >
                        <span class="dot">
                          @if (q.multiSelect) {
                            {{ isSelected(i, opt.label) ? '☑' : '☐' }}
                          } @else {
                            {{ isSelected(i, opt.label) ? '●' : '○' }}
                          }
                        </span>
                        <span class="opt-body">
                          <span class="opt-label">{{ opt.label }}</span>
                          <span class="opt-desc">{{ opt.description }}</span>
                        </span>
                        <span class="kbd">{{ j + 1 }}</span>
                      </button>
                    </li>
                  }
                  <li class="divider"></li>
                  <li>
                    <button
                      type="button"
                      class="opt type-row"
                      [class.selected]="cards()[i].typeOptionActive"
                      [attr.role]="q.multiSelect ? 'checkbox' : 'radio'"
                      [attr.aria-checked]="cards()[i].typeOptionActive"
                      (click)="onToggleType(i, q.multiSelect)"
                    >
                      <span class="dot">
                        @if (q.multiSelect) {
                          {{ cards()[i].typeOptionActive ? '☑' : '☐' }}
                        } @else {
                          {{ cards()[i].typeOptionActive ? '●' : '○' }}
                        }
                      </span>
                      <span class="opt-body">
                        <span class="opt-label">Type something</span>
                        <span class="opt-desc">Free-form answer (the model never sees this row).</span>
                      </span>
                      <span class="kbd">T</span>
                    </button>
                    @if (cards()[i].typeOptionActive) {
                      <textarea
                        class="typed"
                        [ngModel]="cards()[i].typed"
                        (ngModelChange)="onTyped(i, $event)"
                        rows="3"
                        placeholder="Type your answer…"
                        aria-label="Type something"
                      ></textarea>
                    }
                  </li>
                </ul>
              </section>

              <aside class="preview" [class.empty]="!previewFor(i)">
                @if (previewFor(i); as p) {
                  <pre>{{ p }}</pre>
                } @else {
                  <div class="hint">No preview for the focused option.</div>
                }
              </aside>
            </div>
          }

          @if (event().payload.length > 1) {
            <p class="progress">{{ event().payload.length }} questions in this batch</p>
          }
        </div>

        <footer class="ft">
          <button type="button" class="link" (click)="cancel.emit()">
            Skip & abort run
          </button>
          <button
            type="button"
            class="submit"
            [disabled]="!canSubmit()"
            (click)="submit()"
          >
            Submit all
          </button>
        </footer>
      </div>
    </grove-modal>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .qm {
        display: flex;
        flex-direction: column;
        background: var(--color-bg-elevated);
        max-height: calc(100vh - var(--space-8));
        width: 100%;
      }
      .hd {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-6);
        border-bottom: 1px solid var(--color-border-default);
      }
      .chip {
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        background: var(--color-bg-active-item);
        color: var(--color-text-link);
        border-radius: var(--radius-full);
        padding: var(--space-1) var(--space-3);
      }
      .sid {
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
      }
      .close {
        margin-left: auto;
        appearance: none;
        background: transparent;
        border: 0;
        font-size: 1.4rem;
        line-height: 1;
        color: var(--color-text-secondary);
        cursor: pointer;
      }
      .close:hover {
        color: var(--color-text-primary);
      }
      .body {
        padding: var(--space-6);
        overflow: auto;
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      .grid {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--space-4);
      }
      @media (max-width: 720px) {
        .grid {
          grid-template-columns: 1fr;
        }
      }
      .card {
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        padding: var(--space-4);
      }
      .card.standalone {
        background: transparent;
        border: 0;
        padding: 0;
      }
      .card-head {
        display: flex;
        gap: var(--space-3);
        align-items: baseline;
        margin-bottom: var(--space-3);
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
        color: var(--color-text-primary);
        font-weight: var(--font-weight-semibold);
      }
      .opts {
        list-style: none;
        padding: 0;
        margin: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .divider {
        height: 1px;
        background: var(--color-border-muted);
        margin: var(--space-2) 0;
      }
      .opt {
        display: grid;
        grid-template-columns: auto 1fr auto;
        gap: var(--space-3);
        align-items: center;
        width: 100%;
        text-align: left;
        padding: var(--space-3) var(--space-4);
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        cursor: pointer;
        font: inherit;
        color: inherit;
        transition: background var(--transition-fast),
          border-color var(--transition-fast);
      }
      .opt:hover {
        background: var(--color-bg-hover);
      }
      .opt.selected {
        background: var(--color-bg-active-item);
        border-color: var(--color-border-focus);
      }
      .opt:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .opt .dot {
        font-size: 1.1rem;
        color: var(--color-border-default);
      }
      .opt.selected .dot {
        color: var(--color-border-focus);
      }
      .opt-body {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .opt-label {
        font-weight: var(--font-weight-medium);
        color: var(--color-text-primary);
      }
      .opt-desc {
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
      }
      .kbd {
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
        background: var(--color-bg-inset);
        border-radius: var(--radius-sm);
        padding: 0 var(--space-1);
        min-width: 1.4em;
        text-align: center;
      }
      .typed {
        display: block;
        margin-top: var(--space-2);
        width: 100%;
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        padding: var(--space-2);
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        color: var(--color-text-primary);
        resize: vertical;
      }
      .typed:focus {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .preview {
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-muted);
        border-radius: var(--radius-md);
        padding: var(--space-3);
        /* Spec §"Visual styling" / "Preview pane" row: live-modal
         * pane is 24em; the inline historical card uses 16em. */
        max-height: 24em;
        overflow: auto;
      }
      .preview pre {
        margin: 0;
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        line-height: 1.5;
        color: var(--color-text-primary);
        white-space: pre-wrap;
        word-wrap: break-word;
      }
      .preview .hint {
        color: var(--color-text-muted);
        font-size: var(--font-size-sm);
        font-style: italic;
      }
      .progress {
        margin: 0;
        text-align: center;
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
      }
      .ft {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-6);
        border-top: 1px solid var(--color-border-default);
      }
      .link {
        appearance: none;
        background: transparent;
        border: 0;
        color: var(--color-text-secondary);
        font-size: var(--font-size-sm);
        cursor: pointer;
      }
      .link:hover {
        color: var(--color-error-text);
      }
      .submit {
        appearance: none;
        background: var(--color-bg-emphasis);
        color: var(--color-text-on-emphasis);
        border: 0;
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-4);
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        cursor: pointer;
      }
      .submit:hover:not(:disabled) {
        filter: brightness(0.92);
      }
      .submit:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    `,
  ],
})
export class QuestionModalComponent implements OnInit {
  readonly event = input.required<QuestionEvent>();
  readonly sessionId = input<string>('');

  /**
   * AskUserOutput shape per design §"Wire flow end-to-end":
   *
   *   { answers: Record<questionText, string | string[]>, cancelled?: boolean }
   *
   * The model never sees the {selected, typed} decomposition — for
   * single-select with the "Type something" row active, the typed
   * text *is* the answer string; for multi-select the typed text is
   * appended as an extra string in the array. `cancelled` is set
   * elsewhere (the `cancel` output); submit() always emits without it.
   */
  readonly answer = output<AskUserOutput>();
  readonly cancel = output<void>();

  protected readonly cards = signal<readonly CardState[]>([]);
  protected readonly previewFocus = signal<readonly (string | undefined)[]>([]);

  ngOnInit(): void {
    const initial = this.event().payload.map<CardState>(() => ({
      selected: new Set<string>(),
      typed: '',
      typeOptionActive: false,
    }));
    this.cards.set(initial);
    this.previewFocus.set(this.event().payload.map(() => undefined));
  }

  protected sessionShort(): string {
    return this.sessionId().slice(0, 6);
  }

  protected previewFor(i: number): string | undefined {
    return this.previewFocus()[i];
  }

  protected isSelected(cardIndex: number, label: string): boolean {
    return this.cards()[cardIndex]?.selected.has(label) ?? false;
  }

  protected onToggle(cardIndex: number, label: string, multi: boolean): void {
    this.cards.update((cs) =>
      cs.map((c, i) => {
        if (i !== cardIndex) return c;
        const next = new Set(c.selected);
        if (multi) {
          if (next.has(label)) next.delete(label);
          else next.add(label);
        } else {
          next.clear();
          next.add(label);
        }
        return { ...c, selected: next, typeOptionActive: multi ? c.typeOptionActive : false };
      }),
    );
  }

  protected onToggleType(cardIndex: number, multi: boolean): void {
    this.cards.update((cs) =>
      cs.map((c, i) => {
        if (i !== cardIndex) return c;
        if (!multi) {
          // single-select: type-option replaces all selections
          return { ...c, typeOptionActive: !c.typeOptionActive, selected: new Set() };
        }
        return { ...c, typeOptionActive: !c.typeOptionActive };
      }),
    );
  }

  protected onTyped(cardIndex: number, txt: string): void {
    this.cards.update((cs) =>
      cs.map((c, i) => (i === cardIndex ? { ...c, typed: txt } : c)),
    );
  }

  protected onPreview(cardIndex: number, preview: string | undefined): void {
    this.previewFocus.update((arr) => {
      const next = [...arr];
      next[cardIndex] = preview;
      return next;
    });
  }

  protected readonly canSubmit = computed(() => {
    const cards = this.cards();
    if (cards.length === 0) return false;
    return cards.every((c) =>
      c.selected.size > 0 || (c.typeOptionActive && c.typed.trim().length > 0),
    );
  });

  protected submit(): void {
    const out: Record<string, string | string[]> = {};
    const payload = this.event().payload;
    this.cards().forEach((c, i) => {
      const q = payload[i];
      const selected = Array.from(c.selected);
      const typed =
        c.typeOptionActive && c.typed.trim().length > 0 ? c.typed : undefined;
      if (q.multiSelect) {
        const arr = typed ? [...selected, typed] : selected;
        out[q.question] = arr;
      } else {
        /* Single-select: typed text wins over the radio pick — the
         * "Type something" row, when active, replaces the option set.
         * If no text and no selection (shouldn't happen because
         * canSubmit gates), fall back to ''. */
        out[q.question] = typed ?? selected[0] ?? '';
      }
    });
    this.answer.emit({ answers: out });
  }

  @HostListener('document:keydown', ['$event'])
  protected onKey(ev: KeyboardEvent): void {
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
      if (this.canSubmit()) {
        ev.preventDefault();
        this.submit();
      }
    }
  }
}
