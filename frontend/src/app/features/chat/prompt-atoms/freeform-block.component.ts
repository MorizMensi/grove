import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { splitOnDoubleNewline } from './freeform-split';

/**
 * Free-form block — neutral-grey, no left bar, label-less. The
 * canvas's prose surface. Owns its `<textarea>` and the splitter
 * logic: typing `\n\n` (or pasting text containing it) emits a
 * `split` with `{ above, below }` so the parent can replace this
 * block with two free-form blocks.
 *
 * Backspace at position 0 emits `mergeWithPrev` so the parent can
 * glue this block onto its predecessor.
 *
 * The atom is intentionally small — it does not own the canvas
 * order, it does not know about previous/next blocks, it only knows
 * about its own body and what the user is doing inside it.
 */
@Component({
  selector: 'grove-chat-freeform-block',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="freeform"
      [class.dragging]="dragging()"
      [class.lifted]="lifted()"
      [class.fading-in]="fadingIn()"
      [draggable]="!readonly()"
      (dragstart)="onDragStart($event)"
      (dragend)="onDragEnd()"
    >
      <button
        type="button"
        class="handle"
        [hidden]="readonly()"
        [attr.aria-grabbed]="lifted() ? 'true' : 'false'"
        [attr.aria-label]="'Drag handle for free-form block'"
        (keydown)="onHandleKeydown($event)"
        (focus)="onHandleFocus()"
        (blur)="onHandleBlur()"
      >
        <span aria-hidden="true">⠿</span>
      </button>

      <textarea
        #textarea
        class="body"
        [readOnly]="readonly()"
        rows="2"
        placeholder="free-form thought…"
        aria-label="Free-form prompt block"
        (input)="onInput($event)"
        (blur)="onBlur($event)"
        (keydown)="onTextareaKeydown($event)"
      ></textarea>

      @if (!readonly()) {
        <span class="actions" role="group" aria-label="Block actions">
          <button
            type="button"
            class="icon-btn"
            (click)="moveUp.emit()"
            aria-label="Move up"
            title="Move up"
          >↑</button>
          <button
            type="button"
            class="icon-btn"
            (click)="moveDown.emit()"
            aria-label="Move down"
            title="Move down"
          >↓</button>
          <button
            type="button"
            class="icon-btn danger"
            (click)="remove.emit()"
            aria-label="Remove"
            title="Remove"
          >×</button>
        </span>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .freeform {
        display: grid;
        grid-template-columns: auto 1fr auto;
        gap: var(--space-2);
        align-items: start;
        padding: var(--space-2) var(--space-3);
        background: var(--color-freeform-bg);
        border: 1px solid var(--color-freeform-border);
        border-radius: var(--radius-md);
        transition: opacity var(--duration-normal),
          box-shadow var(--duration-normal);
      }
      .freeform.fading-in {
        animation: fadeIn var(--duration-normal) ease-out;
      }
      .freeform.dragging {
        opacity: 0.6;
        cursor: grabbing;
      }
      .freeform.lifted {
        box-shadow: var(--shadow-md);
      }
      @keyframes fadeIn {
        from { opacity: 0; transform: translateY(-2px); }
        to   { opacity: 1; transform: translateY(0); }
      }
      @media (prefers-reduced-motion: reduce) {
        .freeform.fading-in {
          animation: none;
        }
      }

      .handle {
        appearance: none;
        background: transparent;
        border: 0;
        width: 1.5rem;
        height: 1.5rem;
        cursor: grab;
        color: var(--color-text-muted);
        font-size: 1.1em;
        padding: 0;
      }
      .handle:hover {
        color: var(--color-text-secondary);
      }
      .handle:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .freeform.dragging .handle,
      .freeform.lifted .handle {
        cursor: grabbing;
      }

      .body {
        appearance: none;
        background: transparent;
        border: 0;
        box-sizing: border-box;
        color: var(--color-freeform-text);
        font-family: inherit;
        font-size: var(--font-size-base);
        line-height: 1.5;
        /* Auto-resized in JS. resize:none disables manual drag,
         * overflow-y:hidden prevents an internal scrollbar from
         * fighting the JS height calculation. */
        min-height: 3em;
        overflow-y: hidden;
        padding: var(--space-1) 0;
        resize: none;
        width: 100%;
      }
      .body:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
        border-radius: var(--radius-sm);
      }

      .actions {
        display: inline-flex;
        gap: var(--space-1);
        align-items: center;
      }
      .icon-btn {
        appearance: none;
        background: transparent;
        border: 0;
        color: var(--color-text-muted);
        width: 1.5rem;
        height: 1.5rem;
        cursor: pointer;
        font-size: 1em;
        border-radius: var(--radius-sm);
      }
      .icon-btn:hover {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
      }
      .icon-btn.danger:hover {
        color: var(--color-error-icon);
      }
      .icon-btn:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
    `,
  ],
})
export class FreeformBlockComponent implements AfterViewInit {
  readonly body = input<string>('');
  readonly readonly = input<boolean>(false);
  readonly autofocus = input<boolean>(false);
  /** Pulse the fade-in animation once when this is true (set via parent
   *  immediately after the splitter creates this block). */
  readonly justSplit = input<boolean>(false);

  readonly bodyChange = output<string>();
  readonly split = output<{ above: string; below: string }>();
  readonly mergeWithPrev = output<void>();
  readonly remove = output<void>();
  readonly moveUp = output<void>();
  readonly moveDown = output<void>();

  /* Keyboard-drag handshake — the parent canvas listens to lift/drop
   * intents on the handle and reorders accordingly. */
  readonly liftRequest = output<void>();
  readonly dropRequest = output<void>();
  readonly cancelLift = output<void>();
  readonly nudgeUp = output<void>();
  readonly nudgeDown = output<void>();

  private readonly textareaRef =
    viewChild<ElementRef<HTMLTextAreaElement>>('textarea');
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly dragging = signal(false);
  protected readonly lifted = signal(false);
  protected readonly fadingIn = signal(false);

  /** Last body we emitted to the parent; used to skip no-op emits on
   *  blur and to detect external resets in the sync effect. */
  private lastEmittedBody = '';

  constructor() {
    /* External body resets (draft hydration, splitFreeformAt's
     * "above" half, mergeFreeformInto, etc.) write through to the
     * textarea — but only when the user is not actively typing in
     * it. While focused, the textarea is the source of truth; the
     * parent's stale `body` input does not push back into the DOM
     * and clobber the user's caret. */
    effect(() => {
      const next = this.body();
      const ta = this.textareaRef()?.nativeElement;
      if (!ta) return;
      if (document.activeElement === ta) return;
      if (ta.value === next) return;
      ta.value = next;
      this.lastEmittedBody = next;
      this.autoResize();
    });
  }

  ngAfterViewInit(): void {
    /* One-shot setup. Both `autofocus` and `justSplit` are pulses
     * the parent fires the moment this block is created; if we
     * re-ran them on every input change (the previous OnChanges
     * implementation), each keystroke would call `focus()` again
     * and slam the caret back to position 0, producing the
     * "letters typed in reverse" bug. */
    const ta = this.textareaRef()?.nativeElement;
    if (ta) {
      ta.value = this.body();
      this.lastEmittedBody = this.body();
      this.autoResize();
    }
    if (this.justSplit()) {
      this.fadingIn.set(true);
      setTimeout(() => this.fadingIn.set(false), 250);
    }
    if (this.autofocus()) {
      queueMicrotask(() => this.focus(this.body().length));
    }
  }

  /** Caller-friendly hook — the parent uses this after a split. */
  focus(caretAt: number = 0): void {
    const ta = this.textareaRef()?.nativeElement;
    if (!ta) return;
    ta.focus({ preventScroll: true });
    const pos = Math.max(0, Math.min(caretAt, ta.value.length));
    ta.setSelectionRange(pos, pos);
  }

  protected onInput(_ev: Event): void {
    /* User-typing path: never emit. Holding the body inside the
     * textarea while focused keeps each keystroke from round-tripping
     * through the parent's canvas signal (which would re-render this
     * block and disrupt the caret). The split / bodyChange emits
     * happen on blur instead — see `onBlur`. */
    if (this.readonly()) return;
    this.autoResize();
  }

  protected onBlur(ev: FocusEvent): void {
    if (this.readonly()) return;
    const ta = ev.target as HTMLTextAreaElement;
    const next = ta.value;
    const split = splitOnDoubleNewline(next);
    if (split) {
      this.split.emit(split);
      return;
    }
    if (next !== this.lastEmittedBody) {
      this.lastEmittedBody = next;
      this.bodyChange.emit(next);
    }
  }

  protected onTextareaKeydown(ev: KeyboardEvent): void {
    if (this.readonly()) return;
    const ta = ev.target as HTMLTextAreaElement;
    if (
      ev.key === 'Backspace' &&
      ta.selectionStart === 0 &&
      ta.selectionEnd === 0
    ) {
      /* Sync the latest typed text up to the parent before merging,
       * otherwise mergeFreeformInto would join the predecessor with
       * a stale body. */
      if (ta.value !== this.lastEmittedBody) {
        this.lastEmittedBody = ta.value;
        this.bodyChange.emit(ta.value);
      }
      this.mergeWithPrev.emit();
      ev.preventDefault();
    }
  }

  private autoResize(): void {
    const ta = this.textareaRef()?.nativeElement;
    if (!ta) return;
    /* Reset to `auto` first so scrollHeight reflects the natural
     * content height, not the last clamp we set. */
    ta.style.height = 'auto';
    ta.style.height = `${ta.scrollHeight}px`;
  }

  protected onDragStart(ev: DragEvent): void {
    if (this.readonly() || ev.dataTransfer === null) return;
    this.dragging.set(true);
    ev.dataTransfer.setData('application/x-grove-block', 'free-form');
    ev.dataTransfer.effectAllowed = 'move';
  }

  protected onDragEnd(): void {
    this.dragging.set(false);
  }

  protected onHandleKeydown(ev: KeyboardEvent): void {
    if (this.readonly()) return;
    if (ev.key === ' ' || ev.code === 'Space') {
      ev.preventDefault();
      if (this.lifted()) {
        this.lifted.set(false);
        this.dropRequest.emit();
      } else {
        this.lifted.set(true);
        this.liftRequest.emit();
      }
      return;
    }
    if (ev.key === 'Escape' && this.lifted()) {
      ev.preventDefault();
      this.lifted.set(false);
      this.cancelLift.emit();
      return;
    }
    if (this.lifted()) {
      if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        this.nudgeUp.emit();
      } else if (ev.key === 'ArrowDown') {
        ev.preventDefault();
        this.nudgeDown.emit();
      }
    }
  }

  protected onHandleFocus(): void {
    /* Visual lift only; canvas tracks the lifted state separately. */
  }

  protected onHandleBlur(): void {
    if (this.lifted()) {
      this.lifted.set(false);
      this.cancelLift.emit();
    }
  }
}
