import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  OnInit,
  signal,
} from '@angular/core';

import type { PlacedBlock, Role } from '@shared/types/chat';

/**
 * Renders a collapsible, monospace preview of the assembled prompt.
 *
 * The assembly rule is the deterministic top-to-bottom concatenation
 * specified in design-prompting.md §"Assembled prompt": role.prefix
 * followed by each block's body, separated by a single blank line.
 * Empty role or empty canvas drops its separator.
 */
@Component({
  selector: 'grove-chat-prompt-preview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="wrap">
      <button
        type="button"
        class="toggle"
        (click)="toggle()"
        [attr.aria-expanded]="open()"
        aria-controls="preview-body"
      >
        <span class="caret" aria-hidden="true">{{ open() ? '▾' : '▸' }}</span>
        <span>{{ open() ? 'Hide preview' : 'Show preview' }}</span>
        <span class="size">{{ assembled().length }} chars</span>
      </button>
      @if (open()) {
        <pre id="preview-body" class="body">{{ assembled() }}</pre>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .wrap {
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        overflow: hidden;
      }
      .toggle {
        appearance: none;
        background: transparent;
        border: 0;
        width: 100%;
        text-align: left;
        padding: var(--space-2) var(--space-3);
        display: flex;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
        cursor: pointer;
      }
      .toggle:hover {
        color: var(--color-text-primary);
        background: var(--color-bg-hover);
      }
      .caret {
        font-size: 0.75em;
        color: var(--color-text-muted);
      }
      .size {
        margin-left: auto;
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
      }
      .body {
        margin: 0;
        padding: var(--space-3) var(--space-4);
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        line-height: 1.5;
        color: var(--color-text-primary);
        white-space: pre-wrap;
        word-wrap: break-word;
        background: var(--color-bg-inset);
        border-top: 1px solid var(--color-border-default);
        max-height: 24em;
        overflow-y: auto;
      }
    `,
  ],
})
export class PromptPreviewComponent implements OnInit {
  readonly role = input<Role | null>(null);
  readonly canvas = input.required<readonly PlacedBlock[]>();
  readonly initiallyOpen = input<boolean>(false);

  protected readonly open = signal(false);

  ngOnInit(): void {
    this.open.set(this.initiallyOpen());
  }

  protected toggle(): void {
    this.open.update((v) => !v);
  }

  protected readonly assembled = computed(() => {
    const role = this.role();
    const canvas = this.canvas();
    const parts: string[] = [];
    if (role && role.prefix.trim().length > 0) {
      parts.push(role.prefix.trim());
    }
    for (const block of canvas) {
      const body = block.body.trim();
      if (body.length > 0) parts.push(body);
    }
    return parts.join('\n\n');
  });
}
