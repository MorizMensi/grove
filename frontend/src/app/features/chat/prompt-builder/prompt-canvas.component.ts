import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
  signal,
} from '@angular/core';

import { BlockChipComponent } from '../prompt-atoms/block-chip.component';
import { ContextBlockComponent } from '../prompt-atoms/context-block.component';
import { DropIndicatorComponent } from '../prompt-atoms/drop-indicator.component';
import { FreeformBlockComponent } from '../prompt-atoms/freeform-block.component';
import type { PlacedBlock } from '@shared/types/chat';

function isFreeform(b: PlacedBlock): boolean {
  return b.category === null && b.label === null && !b.contextPath;
}

function isContext(b: PlacedBlock): boolean {
  return Boolean(b.contextPath);
}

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
  imports: [
    BlockChipComponent,
    ContextBlockComponent,
    DropIndicatorComponent,
    FreeformBlockComponent,
  ],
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
        <button
          type="button"
          class="empty-state"
          (click)="onEmptyClick()"
          (keydown)="onEmptyKeydown($event)"
          [attr.aria-label]="'Add a free-form block'"
        >
          <p class="big">Drag a block from the palette,</p>
          <p>or start typing to add a free-form block.</p>
        </button>
      } @else {
        <grove-chat-drop-indicator [active]="dragOverIndex() === 0" />
        @for (block of canvas(); track block.instanceId; let i = $index) {
          <div
            class="row"
            (dragover)="onDragOverGap($event, i + 1)"
          >
            @if (isFreeformBlock(block)) {
              <grove-chat-freeform-block
                [body]="block.body"
                [readonly]="readonly()"
                [autofocus]="block.instanceId === pendingFocus()"
                [justSplit]="block.instanceId === pendingFocus()"
                (bodyChange)="bodyChange.emit({ instanceId: block.instanceId, body: $event })"
                (split)="onSplit(block.instanceId, $event)"
                (mergeWithPrev)="onMerge(block.instanceId)"
                (remove)="remove.emit(block.instanceId)"
                (moveUp)="moveUp.emit(block.instanceId)"
                (moveDown)="moveDown.emit(block.instanceId)"
                (liftRequest)="onLift(block.instanceId)"
                (dropRequest)="onDrop()"
                (cancelLift)="onCancelLift()"
                (nudgeUp)="moveUp.emit(block.instanceId)"
                (nudgeDown)="moveDown.emit(block.instanceId)"
              ></grove-chat-freeform-block>
            } @else if (isContextBlock(block)) {
              <grove-chat-context-block
                [path]="block.contextPath ?? ''"
                [cwd]="cwd()"
                [readonly]="readonly()"
                (pathChange)="onContextPathChange(block.instanceId, $event)"
                (bodyChange)="bodyChange.emit({ instanceId: block.instanceId, body: $event })"
                (remove)="remove.emit(block.instanceId)"
                (moveUp)="moveUp.emit(block.instanceId)"
                (moveDown)="moveDown.emit(block.instanceId)"
              ></grove-chat-context-block>
            } @else {
              <grove-chat-block-chip
                [category]="block.category"
                [label]="block.label ?? ''"
                [body]="block.body"
                [mode]="readonly() ? 'placed-readonly' : 'placed'"
                (bodyChange)="bodyChange.emit({ instanceId: block.instanceId, body: $event })"
                (remove)="remove.emit(block.instanceId)"
                (moveUp)="moveUp.emit(block.instanceId)"
                (moveDown)="moveDown.emit(block.instanceId)"
                (liftRequest)="onLift(block.instanceId)"
                (dropRequest)="onDrop()"
                (cancelLift)="onCancelLift()"
                (nudgeUp)="moveUp.emit(block.instanceId)"
                (nudgeDown)="moveDown.emit(block.instanceId)"
              ></grove-chat-block-chip>
            }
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
        appearance: none;
        background: transparent;
        border: 0;
        cursor: text;
        padding: var(--space-4);
        width: 100%;
        text-align: center;
        font: inherit;
      }
      .empty-state:hover {
        color: var(--color-text-secondary);
      }
      .empty-state:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
        border-radius: var(--radius-md);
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
  readonly cwd = input<string>('');
  /** instanceId of a block that should grab focus after the next render. */
  readonly pendingFocus = input<string | null>(null);

  readonly bodyChange = output<{ instanceId: string; body: string }>();
  readonly contextPathChange = output<{
    instanceId: string;
    path: string;
  }>();
  readonly remove = output<string>();
  readonly moveUp = output<string>();
  readonly moveDown = output<string>();
  readonly dropFromPalette = output<{ at: number }>();
  /** Empty-canvas affordance: parent creates an empty free-form block
   *  and sets pendingFocus so the new block grabs the caret. */
  readonly createFreeform = output<{ initialBody?: string }>();
  readonly split = output<{
    instanceId: string;
    above: string;
    below: string;
  }>();
  readonly mergeWithPrev = output<{ instanceId: string }>();

  protected readonly dragOverIndex = signal<number | null>(null);
  protected readonly dragHovered = computed(() => this.dragOverIndex() !== null);
  protected readonly liftedInstanceId = signal<string | null>(null);

  protected onLift(instanceId: string): void {
    this.liftedInstanceId.set(instanceId);
  }

  protected onDrop(): void {
    this.liftedInstanceId.set(null);
  }

  protected onCancelLift(): void {
    this.liftedInstanceId.set(null);
  }

  protected onEmptyClick(): void {
    if (this.readonly()) return;
    this.createFreeform.emit({});
  }

  protected onEmptyKeydown(ev: KeyboardEvent): void {
    if (this.readonly()) return;
    /* Bubble printable keystrokes into a fresh free-form block —
     * the user starts typing without first clicking, the canvas
     * materialises the block, the block grabs focus, the keystroke
     * is replayed by the browser into its textarea. */
    if (ev.key.length === 1 && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
      this.createFreeform.emit({ initialBody: ev.key });
      ev.preventDefault();
    }
  }

  protected isFreeformBlock(b: PlacedBlock): boolean {
    return isFreeform(b);
  }

  protected isContextBlock(b: PlacedBlock): boolean {
    return isContext(b);
  }

  protected onContextPathChange(instanceId: string, path: string): void {
    this.contextPathChange.emit({ instanceId, path });
  }

  protected onSplit(
    instanceId: string,
    payload: { above: string; below: string },
  ): void {
    this.split.emit({ instanceId, ...payload });
  }

  protected onMerge(instanceId: string): void {
    this.mergeWithPrev.emit({ instanceId });
  }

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
