import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';

import { BlockChipComponent } from '../prompt-atoms/block-chip.component';
import { DropIndicatorComponent } from '../prompt-atoms/drop-indicator.component';
import type { PlacedBlock } from '@shared/types/chat';

/**
 * Canvas — the ordered list of placed blocks.
 *
 * Drag-and-drop is HTML5-native. We track the *target gap index* the
 * user is hovering and render a single `<grove-chat-drop-indicator>`
 * between blocks as a visual anchor. Re-emit user intent (move,
 * remove, add) upward; the parent shell owns the canonical state.
 */
@Component({
  selector: 'grove-chat-prompt-canvas',
  standalone: true,
  imports: [BlockChipComponent, DropIndicatorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="canvas"
      [class.empty]="canvas().length === 0"
      [class.drag-target]="dragHovered()"
      (dragover)="onDragOverCanvas($event)"
      (dragleave)="onDragLeave()"
      (drop)="onDropCanvas($event)"
    >
      @if (canvas().length === 0) {
        <div class="empty-state">
          <p class="big">Drag a block from the palette,</p>
          <p>or start typing to add a free-form block.</p>
        </div>
      } @else {
        <grove-chat-drop-indicator [active]="dragOverIndex() === 0" />
        @for (block of canvas(); track block.instanceId; let i = $index) {
          <div
            class="row"
            (dragover)="onDragOverGap($event, i + 1)"
          >
            <grove-chat-block-chip
              [category]="block.category"
              [label]="block.label ?? ''"
              [body]="block.body"
              [mode]="readonly() ? 'placed-readonly' : 'placed'"
              (bodyChange)="bodyChange.emit({ instanceId: block.instanceId, body: $event })"
              (remove)="remove.emit(block.instanceId)"
              (moveUp)="moveUp.emit(block.instanceId)"
              (moveDown)="moveDown.emit(block.instanceId)"
            ></grove-chat-block-chip>
          </div>
          <grove-chat-drop-indicator [active]="dragOverIndex() === i + 1" />
        }
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .canvas {
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        padding: var(--space-3);
        min-height: 16em;
        display: flex;
        flex-direction: column;
        transition: border-color var(--transition-fast),
          background var(--transition-fast);
      }
      .canvas.drag-target {
        border-color: var(--color-dropzone-border);
        border-style: dashed;
        background: var(--color-dropzone-bg);
      }
      .canvas.empty {
        align-items: center;
        justify-content: center;
        text-align: center;
      }
      .empty-state {
        color: var(--color-text-muted);
      }
      .empty-state .big {
        margin: 0;
        color: var(--color-text-secondary);
        font-size: var(--font-size-base);
      }
      .empty-state p {
        margin: 0;
      }
      .row {
        display: block;
      }
    `,
  ],
})
export class PromptCanvasComponent {
  readonly canvas = input.required<readonly PlacedBlock[]>();
  readonly readonly = input<boolean>(false);

  readonly bodyChange = output<{ instanceId: string; body: string }>();
  readonly remove = output<string>();
  readonly moveUp = output<string>();
  readonly moveDown = output<string>();
  readonly dropFromPalette = output<{ at: number }>();

  protected readonly dragOverIndex = signal<number | null>(null);
  protected readonly dragHovered = computed(() => this.dragOverIndex() !== null);

  protected onDragOverCanvas(ev: DragEvent): void {
    if (!this.acceptsDrop(ev)) return;
    ev.preventDefault();
    if (this.canvas().length === 0) {
      this.dragOverIndex.set(0);
    }
    if (ev.dataTransfer) {
      ev.dataTransfer.dropEffect = 'move';
    }
  }

  protected onDragOverGap(ev: DragEvent, idx: number): void {
    if (!this.acceptsDrop(ev)) return;
    ev.preventDefault();
    ev.stopPropagation();
    this.dragOverIndex.set(idx);
  }

  protected onDragLeave(): void {
    this.dragOverIndex.set(null);
  }

  protected onDropCanvas(ev: DragEvent): void {
    if (!this.acceptsDrop(ev)) return;
    ev.preventDefault();
    const at = this.dragOverIndex() ?? this.canvas().length;
    this.dropFromPalette.emit({ at });
    this.dragOverIndex.set(null);
  }

  private acceptsDrop(ev: DragEvent): boolean {
    if (this.readonly()) return false;
    return ev.dataTransfer?.types.includes('application/x-grove-block') ?? false;
  }
}
