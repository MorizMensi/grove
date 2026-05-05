import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

import type { BlockCategory } from '@shared/types/chat';

export type BlockChipMode =
  | 'palette' /* draggable from the palette, no edit affordance */
  | 'placed' /* on the canvas, editable + reorderable */
  | 'placed-readonly' /* on the canvas in an embed read-only */
  | 'tool-row' /* small chip, used in the tools-editor */;

@Component({
  selector: 'grove-chat-block-chip',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="chip"
      [attr.data-mode]="mode()"
      [attr.data-category]="category()"
      [class.editing]="editing()"
      [class.dragging]="dragging()"
      [class.lifted]="lifted()"
      [draggable]="canDrag()"
      [tabindex]="canFocusForEdit() ? 0 : -1"
      (dragstart)="onDragStart($event)"
      (dragend)="onDragEnd()"
      (keydown)="onChipKeydown($event)"
    >
      @if (mode() === 'placed' || mode() === 'placed-readonly') {
        <button
          type="button"
          class="handle"
          [attr.aria-grabbed]="lifted() ? 'true' : 'false'"
          [attr.aria-label]="'Drag handle for ' + (label() ?? 'block')"
          [hidden]="mode() === 'placed-readonly'"
          (keydown)="onHandleKeydown($event)"
          (blur)="onHandleBlur()"
        >
          <span aria-hidden="true">⠿</span>
        </button>
      }

      @if (label()) {
        <span class="cat">{{ label() }}</span>
      }

      @if (editing()) {
        <textarea
          #editor
          class="body editor"
          [ngModel]="body()"
          (ngModelChange)="bodyChange.emit($event)"
          (blur)="onBlurEditor()"
          (keydown)="onEditorKeydown($event)"
          rows="3"
          aria-label="Edit block body"
        ></textarea>
      } @else {
        <span class="body">{{ body() }}</span>
      }

      @if (mode() === 'placed') {
        <span class="actions" role="group" aria-label="Block actions">
          <button
            type="button"
            class="icon-btn"
            (click)="toggleEdit()"
            [attr.aria-pressed]="editing()"
            title="Edit body (Enter)"
          >
            ✎
          </button>
          <button
            type="button"
            class="icon-btn"
            (click)="moveUp.emit()"
            title="Move up"
          >
            ↑
          </button>
          <button
            type="button"
            class="icon-btn"
            (click)="moveDown.emit()"
            title="Move down"
          >
            ↓
          </button>
          <button
            type="button"
            class="icon-btn danger"
            (click)="remove.emit()"
            title="Remove"
          >
            ×
          </button>
        </span>
      }
    </div>
  `,
  styleUrl: './block-chip.component.scss',
})
export class BlockChipComponent {
  readonly mode = input<BlockChipMode>('placed');
  readonly category = input<BlockCategory | null>(null);
  readonly label = input<string | null>(null);
  readonly body = input<string>('');
  readonly draggable = input<boolean>(true);

  readonly bodyChange = output<string>();
  readonly remove = output<void>();
  readonly moveUp = output<void>();
  readonly moveDown = output<void>();
  readonly dragStarted = output<void>();
  readonly dragEnded = output<void>();

  /* Keyboard-drag handshake — the parent canvas listens to lift/drop
   * intents on the handle and reorders accordingly. */
  readonly liftRequest = output<void>();
  readonly dropRequest = output<void>();
  readonly cancelLift = output<void>();
  readonly nudgeUp = output<void>();
  readonly nudgeDown = output<void>();

  private readonly editorRef =
    viewChild<ElementRef<HTMLTextAreaElement>>('editor');

  protected readonly editing = signal(false);
  protected readonly dragging = signal(false);
  protected readonly lifted = signal(false);

  /** Body value at edit-start; restored on Esc. */
  private snapshot = '';

  protected canDrag(): boolean {
    return (
      this.draggable() &&
      this.mode() !== 'placed-readonly' &&
      !this.editing() &&
      !this.lifted()
    );
  }

  protected canFocusForEdit(): boolean {
    return this.mode() === 'placed' && !this.editing();
  }

  protected toggleEdit(): void {
    if (this.editing()) {
      this.editing.set(false);
      return;
    }
    this.snapshot = this.body();
    this.editing.set(true);
    queueMicrotask(() => this.editorRef()?.nativeElement.focus());
  }

  protected onBlurEditor(): void {
    this.editing.set(false);
  }

  protected onEditorKeydown(ev: KeyboardEvent): void {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      this.bodyChange.emit(this.snapshot);
      this.editing.set(false);
      return;
    }
    if (ev.key === 'Enter' && !ev.shiftKey) {
      const ta = ev.target as HTMLTextAreaElement;
      /* Single-line: Enter saves. Multi-line: Enter inserts a newline.
       * Mirrors the spec's "Enter outside multiline saves" — we treat
       * "outside multiline" as a body that doesn't yet contain newlines. */
      if (!ta.value.includes('\n')) {
        ev.preventDefault();
        this.editing.set(false);
      }
    }
  }

  protected onChipKeydown(ev: KeyboardEvent): void {
    if (this.mode() !== 'placed') return;
    if (this.editing()) return;
    if (ev.target !== ev.currentTarget) return;
    if (ev.key === 'Enter') {
      ev.preventDefault();
      this.toggleEdit();
    }
  }

  protected onHandleKeydown(ev: KeyboardEvent): void {
    if (this.mode() !== 'placed') return;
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

  protected onHandleBlur(): void {
    if (this.lifted()) {
      this.lifted.set(false);
      this.cancelLift.emit();
    }
  }

  protected onDragStart(ev: DragEvent): void {
    if (!this.canDrag() || ev.dataTransfer === null) return;
    this.dragging.set(true);
    ev.dataTransfer.setData('application/x-grove-block', this.label() ?? 'free-form');
    ev.dataTransfer.effectAllowed = 'move';
    this.dragStarted.emit();
  }

  protected onDragEnd(): void {
    this.dragging.set(false);
    this.dragEnded.emit();
  }
}
