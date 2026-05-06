import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';

import { BlockChipComponent } from '../prompt-atoms/block-chip.component';
import type {
  BlockCategory,
  BlockSource,
} from '@shared/types/chat';

const CATEGORIES: readonly BlockCategory[] = [
  'behavior',
  'output',
  'scope',
  'style',
  'safety',
  'context',
];

const CATEGORY_LABEL: Record<BlockCategory, string> = {
  behavior: 'Behavior',
  output: 'Output',
  scope: 'Scope',
  style: 'Style',
  safety: 'Safety',
  context: 'Context',
};

@Component({
  selector: 'grove-chat-preset-palette',
  standalone: true,
  imports: [BlockChipComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="palette">
      @for (cat of categories; track cat) {
        <section class="group" [attr.data-category]="cat">
          <h3 class="group-title">{{ catLabel(cat) }}</h3>
          <div class="row">
            @for (b of blocksFor(cat); track b.id) {
              <grove-chat-block-chip
                mode="palette"
                [category]="b.category"
                [label]="b.label"
                [body]="b.body"
                (dragStarted)="dragStart.emit(b)"
              ></grove-chat-block-chip>
            }
            @if (cat === 'context') {
              <button
                type="button"
                class="add-context"
                (click)="addContext.emit()"
                title="Add a file or folder context block"
              >
                <span aria-hidden="true">📄</span>
                <span>Add context…</span>
              </button>
            }
          </div>
        </section>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .palette {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .group {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .group-title {
        margin: 0;
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-semibold);
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }
      .row {
        display: grid;
        grid-template-columns: 1fr;
        gap: var(--space-2);
        align-items: stretch;
      }
      .add-context {
        appearance: none;
        background: var(--color-bg-inset);
        border: 1px dashed var(--color-border-default);
        color: var(--color-text-secondary);
        padding: var(--space-2) var(--space-3);
        border-radius: var(--radius-md);
        font-size: var(--font-size-sm);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
      }
      .add-context:hover {
        border-color: var(--color-border-focus);
        color: var(--color-text-primary);
      }
    `,
  ],
})
export class PresetPaletteComponent {
  readonly blocks = input.required<readonly BlockSource[]>();

  readonly dragStart = output<BlockSource>();
  readonly addContext = output<void>();

  protected readonly categories = CATEGORIES;
  protected catLabel(c: BlockCategory): string {
    return CATEGORY_LABEL[c];
  }
  protected readonly blocksByCategory = computed(() => {
    const map = new Map<BlockCategory, BlockSource[]>();
    for (const cat of CATEGORIES) map.set(cat, []);
    for (const b of this.blocks()) {
      map.get(b.category)?.push(b);
    }
    return map;
  });
  protected blocksFor(cat: BlockCategory): readonly BlockSource[] {
    return this.blocksByCategory().get(cat) ?? [];
  }
}
