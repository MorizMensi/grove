import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  input,
  OnDestroy,
  OnInit,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ModalComponent } from '../../../shared/modal/modal.component';
import { MdNodeComponent } from '../../../shared/doclang/md-node.component';
import { sanitizePreviewMarkdown } from './sanitize-preview-markdown';
import { QuestionRecallService } from './question-recall.service';
import type {
  AskUserOutput,
  QuestionEvent,
} from '@shared/types/chat';

interface CardState {
  /** chosen labels (single-select length ≤ 1; multi-select unbounded) */
  selected: ReadonlySet<string>;
  /** "Type something" textarea content. Always rendered per spec
   *  §"The modal" — "always present, never gated"; non-empty content
   *  is what counts as "type-row engaged" for submission. */
  typed: string;
  /** True when the card was pre-filled from a prior answer to the
   *  same question text in the same session. Drives the
   *  bi-arrow-counterclockwise indicator next to the engaged
   *  option(s) per spec §"The modal — Recall". */
  recalled: boolean;
}

@Component({
  selector: 'grove-chat-question-modal',
  standalone: true,
  imports: [FormsModule, ModalComponent, MdNodeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <grove-modal
      [label]="event().payload.length + ' question' + (event().payload.length === 1 ? '' : 's')"
      verticalAlign="center"
      style="--modal-width: min(960px, calc(100% - 2rem));"
      (closed)="onCloseRequest()"
    >
      <div class="qm">
        <header class="hd">
          <span class="chip">{{ event().payload.length }} question{{
            event().payload.length === 1 ? '' : 's'
          }}</span>
          <span class="sid">session {{ sessionShort() }}</span>
          <button
            type="button"
            class="close"
            (click)="onCloseRequest()"
            aria-label="Close"
          >
            ×
          </button>
        </header>

        <div class="body">
          @for (q of event().payload; track q.question; let i = $index) {
            <div class="grid">
              <section
                class="card"
                role="group"
                [attr.data-card-index]="i"
                [attr.aria-label]="
                  event().payload.length > 1
                    ? 'Question ' + (i + 1) + ' of ' + event().payload.length + ': ' + q.question
                    : q.question
                "
                [class.standalone]="event().payload.length === 1"
              >
                <div class="card-head">
                  <span class="q-header" aria-hidden="true">⌗ {{ q.header }}</span>
                  <div class="q-text">
                    <md-node [markdown]="q.question"></md-node>
                  </div>
                </div>
                <ul
                  class="opts"
                  [attr.role]="q.multiSelect ? 'group' : 'radiogroup'"
                  [attr.data-card-index]="i"
                >
                  @for (opt of q.options; track opt.label; let j = $index) {
                    <li>
                      <button
                        type="button"
                        class="opt"
                        [class.selected]="isSelected(i, opt.label)"
                        [attr.role]="q.multiSelect ? 'checkbox' : 'radio'"
                        [attr.aria-checked]="isSelected(i, opt.label)"
                        (click)="onToggle(i, opt.label, q.multiSelect)"
                        (focus)="onOptionFocus(i, opt.preview)"
                      >
                        <span class="dot">
                          @if (q.multiSelect) {
                            {{ isSelected(i, opt.label) ? '☑' : '☐' }}
                          } @else {
                            {{ isSelected(i, opt.label) ? '●' : '○' }}
                          }
                        </span>
                        <span class="opt-body">
                          <span class="opt-label">
                            {{ opt.label }}
                            @if (cards()[i].recalled && isSelected(i, opt.label)) {
                              <i
                                class="bi bi-arrow-counterclockwise recall"
                                title="Pre-filled from earlier in this session"
                                aria-label="Pre-filled from earlier in this session"
                              ></i>
                            }
                          </span>
                          <span class="opt-desc">{{ opt.description }}</span>
                        </span>
                        <span class="kbd">{{ j + 1 }}</span>
                      </button>
                    </li>
                  }
                  <li class="divider"></li>
                  <li class="type-row">
                    <label
                      class="opt opt-type"
                      [class.engaged]="typeActive(i)"
                      [attr.for]="'qm-typed-' + i"
                    >
                      <span class="dot" aria-hidden="true">
                        @if (q.multiSelect) {
                          {{ typeActive(i) ? '☑' : '☐' }}
                        } @else {
                          {{ typeActive(i) ? '●' : '○' }}
                        }
                      </span>
                      <span class="opt-body">
                        <span class="opt-label">
                          Type something
                          @if (cards()[i].recalled && typeActive(i)) {
                            <i
                              class="bi bi-arrow-counterclockwise recall"
                              title="Pre-filled from earlier in this session"
                              aria-label="Pre-filled from earlier in this session"
                            ></i>
                          }
                        </span>
                        <span class="opt-desc">
                          Free-form answer (the model never sees this row).
                        </span>
                      </span>
                      <span class="kbd">T</span>
                    </label>
                    <textarea
                      [id]="'qm-typed-' + i"
                      class="typed"
                      [ngModel]="cards()[i].typed"
                      (ngModelChange)="onTyped(i, $event)"
                      (focus)="activeCardIndex.set(i)"
                      rows="3"
                      placeholder="Type your answer…"
                      aria-label="Type something"
                    ></textarea>
                  </li>
                </ul>
              </section>

              <aside class="preview" [class.empty]="!previewFor(i)">
                @if (previewFor(i); as p) {
                  <md-node [markdown]="sanitizePreview(p)"></md-node>
                } @else {
                  <div class="hint">No preview for the focused option.</div>
                }
              </aside>
            </div>
          }

          @if (event().payload.length > 1) {
            <p class="progress" aria-live="polite">
              Card {{ activeCardIndex() + 1 }} of {{ event().payload.length }}
            </p>
          }
        </div>

        @if (confirmingCancel()) {
          <footer class="ft confirm-cancel" role="alertdialog" aria-label="Confirm abort">
            <span class="confirm-text">
              Abort the run? The agent will be cancelled.
            </span>
            <button
              type="button"
              class="link"
              (click)="confirmingCancel.set(false)"
            >
              Keep editing
            </button>
            <button
              type="button"
              class="submit submit-warn"
              (click)="emitCancelled()"
            >
              Yes, abort
            </button>
          </footer>
        } @else {
          <footer class="ft">
            <button type="button" class="link" (click)="emitCancelled()">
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
        }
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
        corner-shape: round;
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
        /* Spec §"Visual styling" — sticky-bottom progress hint
         * "Card N of M" while scrolling between cards in a multi-
         * question stack. The gradient softens the transition from
         * scrolling cards into the sticky band so the hint reads as
         * floating, not pinned. */
        position: sticky;
        bottom: 0;
        margin: 0;
        padding: var(--space-3) 0 var(--space-2) 0;
        text-align: center;
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
        background: linear-gradient(
          to bottom,
          transparent 0%,
          var(--color-bg-elevated) 30%
        );
        pointer-events: none;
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
      .opt-type {
        cursor: text;
      }
      .opt-type.engaged .dot {
        color: var(--color-border-focus);
      }
      .recall {
        margin-left: var(--space-1);
        color: var(--color-text-muted);
        font-size: var(--font-size-xs);
      }
      .confirm-cancel {
        background: var(--color-warning-bg);
      }
      .confirm-text {
        flex: 1;
        color: var(--color-warning-text);
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
      }
      .submit-warn {
        background: var(--color-error-bg);
        color: var(--color-error-text);
        border: 1px solid var(--color-error-border);
      }
    `,
  ],
})
export class QuestionModalComponent
  implements OnInit, AfterViewInit, OnDestroy
{
  private readonly hostRef: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly recallService = inject(QuestionRecallService);

  /** IntersectionObserver tracking which card is most-visible while
   *  the user scrolls; updates activeCardIndex so the sticky
   *  "Card N of M" hint stays in sync with the scroll position. */
  private cardObserver?: IntersectionObserver;

  readonly event = input.required<QuestionEvent>();
  readonly sessionId = input<string>('');

  /**
   * AskUserOutput shape per design §"Wire flow end-to-end":
   *
   *   { answers: Record<questionText, string | string[]>, cancelled?: boolean }
   *
   * The model never sees the {selected, typed} decomposition — for
   * single-select with the "Type something" row engaged, the typed
   * text *is* the answer string; for multi-select the typed text is
   * appended as an extra string in the array.
   *
   * The cancellation paths (× / Esc-confirmed / "Skip & abort run" /
   * backdrop-confirmed / "Yes, abort" footer button) emit through the
   * same output with `cancelled: true` so the parent forwards a
   * single coherent answer to the agent. The shell gates the
   * subsequent SIGINT chain on the `cancelled` flag.
   */
  readonly answer = output<AskUserOutput>();

  protected readonly cards = signal<readonly CardState[]>([]);
  protected readonly previewFocus = signal<readonly (string | undefined)[]>([]);
  /**
   * Index of the card the user is currently interacting with. Updated
   * on option focus + textarea focus; the keyboard shortcuts (1-4, T,
   * Enter) target this card. Defaults to 0 so a fresh-open modal
   * accepts shortcuts before any focus event has fired.
   */
  protected readonly activeCardIndex = signal<number>(0);
  /**
   * Spec §"The modal" — pressing Esc opens a close confirmation
   * rather than dismissing immediately. Backdrop click and the ×
   * button share the same path; only the explicit "Skip & abort run"
   * footer button cancels without confirmation.
   */
  protected readonly confirmingCancel = signal<boolean>(false);

  ngOnInit(): void {
    const sid = this.sessionId();
    const initial = this.event().payload.map<CardState>((q) => {
      const prior = this.recallService.recall(sid, q.question);
      if (prior === undefined) {
        return { selected: new Set<string>(), typed: '', recalled: false };
      }
      const optionLabels = new Set(q.options.map((o) => o.label));
      if (Array.isArray(prior)) {
        /* multi-select: radio labels go into `selected`; anything that
         * isn't a known option label was a "Type something" answer. */
        const selected = new Set<string>();
        let typed = '';
        for (const item of prior) {
          if (optionLabels.has(item)) selected.add(item);
          else typed = item;
        }
        return { selected, typed, recalled: true };
      }
      /* single string: matches an option label → radio pick;
       * otherwise it was typed text. */
      if (typeof prior === 'string' && optionLabels.has(prior)) {
        return {
          selected: new Set([prior]),
          typed: '',
          recalled: true,
        };
      }
      return {
        selected: new Set<string>(),
        typed: typeof prior === 'string' ? prior : '',
        recalled: true,
      };
    });
    this.cards.set(initial);
    this.previewFocus.set(this.event().payload.map(() => undefined));
  }

  ngAfterViewInit(): void {
    if (this.event().payload.length <= 1) return;
    const root = this.hostRef.nativeElement.querySelector(
      '.body',
    ) as HTMLElement | null;
    if (!root) return;
    this.cardObserver = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const e of entries) {
          if (e.intersectionRatio > bestRatio) {
            bestRatio = e.intersectionRatio;
            const raw = (e.target as HTMLElement).getAttribute(
              'data-card-index',
            );
            const idx = raw === null ? NaN : Number(raw);
            if (Number.isFinite(idx)) bestIdx = idx;
          }
        }
        if (bestIdx >= 0) this.activeCardIndex.set(bestIdx);
      },
      { root, threshold: [0.25, 0.5, 0.75] },
    );
    const cards = this.hostRef.nativeElement.querySelectorAll('section.card');
    cards.forEach((c) => this.cardObserver!.observe(c));
  }

  ngOnDestroy(): void {
    this.cardObserver?.disconnect();
  }

  protected sessionShort(): string {
    return this.sessionId().slice(0, 6);
  }

  /**
   * Spec §"The modal" — preview rendering accepts markdown (plain
   * text, fenced code, images via `_content/` only). External
   * URLs are stripped before doclang sees them so the preview pane
   * cannot fetch off-origin assets.
   */
  protected sanitizePreview(markdown: string): string {
    return sanitizePreviewMarkdown(markdown);
  }

  protected previewFor(i: number): string | undefined {
    return this.previewFocus()[i];
  }

  protected isSelected(cardIndex: number, label: string): boolean {
    return this.cards()[cardIndex]?.selected.has(label) ?? false;
  }

  /**
   * "Type something" row is engaged whenever the textarea has
   * non-empty trimmed content. No separate gate state per spec
   * §"The modal" — the row is always present and the typed text
   * itself is the source of truth.
   */
  protected typeActive(cardIndex: number): boolean {
    return (this.cards()[cardIndex]?.typed ?? '').trim().length > 0;
  }

  protected onToggle(cardIndex: number, label: string, multi: boolean): void {
    this.cards.update((cs) =>
      cs.map((c, i) => {
        if (i !== cardIndex) return c;
        const next = new Set(c.selected);
        if (multi) {
          if (next.has(label)) next.delete(label);
          else next.add(label);
          return { ...c, selected: next };
        }
        /* Single-select: clicking a radio is mutually exclusive with
         * the type-row per spec ("acts as one more radio"), so clear
         * any typed text the user had partially entered. */
        next.clear();
        next.add(label);
        return { ...c, selected: next, typed: '' };
      }),
    );
  }

  protected onTyped(cardIndex: number, txt: string): void {
    this.cards.update((cs) =>
      cs.map((c, i) => {
        if (i !== cardIndex) return c;
        const multi = this.event().payload[i]?.multiSelect ?? false;
        if (!multi && txt.trim().length > 0) {
          /* Single-select: typing into the textarea is mutually
           * exclusive with radio picks. */
          return { ...c, typed: txt, selected: new Set() };
        }
        return { ...c, typed: txt };
      }),
    );
  }

  protected onOptionFocus(cardIndex: number, preview: string | undefined): void {
    this.activeCardIndex.set(cardIndex);
    this.previewFocus.update((arr) => {
      const next = [...arr];
      next[cardIndex] = preview;
      return next;
    });
  }

  protected readonly canSubmit = computed(() => {
    const cards = this.cards();
    if (cards.length === 0) return false;
    return cards.every(
      (c) => c.selected.size > 0 || c.typed.trim().length > 0,
    );
  });

  protected submit(): void {
    const out: Record<string, string | string[]> = {};
    const payload = this.event().payload;
    this.cards().forEach((c, i) => {
      const q = payload[i];
      const selected = Array.from(c.selected);
      const typed = c.typed.trim().length > 0 ? c.typed.trim() : undefined;
      if (q.multiSelect) {
        const arr = typed ? [...selected, typed] : selected;
        out[q.question] = arr;
      } else {
        /* Single-select: typed text wins over the radio pick — the
         * "Type something" row, when engaged, replaces the option set.
         * If no text and no selection (shouldn't happen because
         * canSubmit gates), fall back to ''. */
        out[q.question] = typed ?? selected[0] ?? '';
      }
    });
    /* Record before emitting so a follow-up question with the same
     * text in the same session sees the answer immediately. */
    this.recallService.remember(this.sessionId(), out);
    this.answer.emit({ answers: out });
  }

  /**
   * Close-request entry point. Esc, backdrop click, and × all flow
   * through here. First trigger arms the confirmation state; second
   * trigger (or the explicit "Yes, abort" button) emits a cancelled
   * answer so the shell can deliver `{cancelled: true}` to the agent
   * and trigger the SIGINT chain (spec §"Wire flow end-to-end" edge
   * case 2).
   */
  protected onCloseRequest(): void {
    if (this.confirmingCancel()) {
      this.emitCancelled();
      return;
    }
    this.confirmingCancel.set(true);
  }

  /**
   * Single emit point for every cancel-the-run path. The shell
   * branches on `answer.cancelled === true` to also issue the abort
   * RPC; the wire shape mirrors what the agent's MCP tool would
   * receive on a normal answer, so the model returns from
   * `ask_user` cleanly.
   */
  protected emitCancelled(): void {
    this.answer.emit({ answers: {}, cancelled: true });
  }

  @HostListener('document:keydown', ['$event'])
  protected onKey(ev: KeyboardEvent): void {
    /* Cmd/Ctrl+Enter submits even from inside a textarea — the user
     * has explicitly opted into the keyboard chord. */
    if ((ev.metaKey || ev.ctrlKey) && ev.key === 'Enter') {
      if (this.canSubmit()) {
        ev.preventDefault();
        this.submit();
      }
      return;
    }

    /* Everything below is for non-text-input contexts; typing into
     * the textarea must not steal `1`/`2`/`T`/`Enter`. */
    if (this.isInTextInput(ev.target)) return;

    if (ev.key === 'Enter') {
      if (this.canSubmit()) {
        ev.preventDefault();
        this.submit();
      }
      return;
    }
    if (ev.key === 't' || ev.key === 'T') {
      this.focusTyped(this.activeCardIndex());
      ev.preventDefault();
      return;
    }
    if (/^[1-4]$/.test(ev.key)) {
      this.focusOption(this.activeCardIndex(), Number(ev.key) - 1);
      ev.preventDefault();
    }
  }

  private isInTextInput(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName.toLowerCase();
    return tag === 'textarea' || tag === 'input' || target.isContentEditable;
  }

  private focusOption(cardIdx: number, optIdx: number): void {
    const opts = this.hostRef.nativeElement.querySelectorAll<HTMLButtonElement>(
      `ul.opts[data-card-index="${cardIdx}"] > li > button.opt`,
    );
    opts[optIdx]?.focus();
  }

  private focusTyped(cardIdx: number): void {
    const id = `qm-typed-${cardIdx}`;
    const target = this.hostRef.nativeElement.ownerDocument.getElementById(id);
    if (target instanceof HTMLTextAreaElement) target.focus();
  }
}
