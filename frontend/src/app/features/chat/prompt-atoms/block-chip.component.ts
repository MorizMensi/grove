import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
  signal,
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
      [draggable]="canDrag()"
      (dragstart)="onDragStart($event)"
      (dragend)="onDragEnd()"
    >
      @if (mode() === 'placed' || mode() === 'placed-readonly') {
        <button
          type="button"
          class="handle"
          [attr.aria-grabbed]="false"
          [attr.aria-label]="'Drag handle for ' + (label() ?? 'block')"
          [hidden]="mode() === 'placed-readonly'"
        >
          <span aria-hidden="true">⠿</span>
        </button>
      }

      @if (label()) {
        <span class="cat">{{ label() }}</span>
      }

      @if (editing()) {
        <textarea
          class="body editor"
          [ngModel]="body()"
          (ngModelChange)="bodyChange.emit($event)"
          (blur)="onBlurEditor()"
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
            title="Edit body"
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

  protected readonly editing = signal(false);
  protected readonly dragging = signal(false);

  protected canDrag(): boolean {
    return this.draggable() && this.mode() !== 'placed-readonly' && !this.editing();
  }

  protected toggleEdit(): void {
    this.editing.update((v) => !v);
  }

  protected onBlurEditor(): void {
    this.editing.set(false);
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
