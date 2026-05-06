import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

import { StatusBadgeComponent } from '../shared-atoms/status-badge.component';
import type { ToolCardEvent, ToolStatus } from '@shared/types/chat';

const TOOL_ICON: Record<string, string> = {
  Read: '📄',
  Write: '✎',
  Edit: '✎',
  MultiEdit: '✎',
  Grep: '🔍',
  Glob: '🗂',
  Bash: '⌨',
  WebFetch: '🌐',
  WebSearch: '🔎',
};

/**
 * Tools that get a snippet card per spec §"Tool card anatomy"
 * line 1410: "shown only for `Bash`, `Grep`, `Glob`, `WebFetch`,
 * `WebSearch`, errors". Successful Read/Edit/Write/MultiEdit etc.
 * stay summary-only — without the gate the reducer's stringified
 * tool_result content lit up *every* tool card (a successful Read
 * showed a 12em window of file contents, which the spec calls out
 * as the wrong default).
 */
const SNIPPET_TOOLS: ReadonlySet<string> = new Set([
  'Bash',
  'Grep',
  'Glob',
  'WebFetch',
  'WebSearch',
]);

@Component({
  selector: 'grove-chat-event-tool',
  standalone: true,
  imports: [StatusBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="card" [attr.data-status]="event().status">
      <header class="hd">
        <span class="icon" aria-hidden="true">{{ icon() }}</span>
        <span class="name">{{ event().toolName }}</span>
        @if (elapsedLabel(); as e) { <span class="meta">{{ e }}</span> }
        <grove-chat-status-badge [status]="event().status"></grove-chat-status-badge>
      </header>
      <p class="summary">{{ event().summary }}</p>
      @if (event().snippet && shouldShowSnippet()) {
        <div class="snippet-frame">
          <pre class="snippet">{{ event().snippet }}</pre>
        </div>
      }
    </article>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .card {
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        padding: var(--space-3) var(--space-4);
      }
      .card[data-status='error'] {
        border-color: var(--color-error-border);
      }
      .card[data-status='aborted'] {
        border-color: var(--color-warning-border);
      }
      .hd {
        display: grid;
        grid-template-columns: auto auto 1fr auto;
        gap: var(--space-3);
        align-items: center;
      }
      .icon {
        font-size: 1.1rem;
      }
      .name {
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        color: var(--color-text-primary);
      }
      .meta {
        font-size: var(--font-size-xs);
        font-family: var(--font-mono);
        color: var(--color-text-muted);
      }
      .summary {
        margin: var(--space-2) 0 0 0;
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
        word-break: break-all;
      }
      /* Snippet frame: wraps the scrollable <pre> with a fade-out
       * gradient at the bottom edge so a clipped snippet looks
       * intentional (design §1410) instead of a sharp cut. The
       * gradient sits in the frame, not the <pre>, so it never
       * scrolls with the content. pointer-events:none lets clicks /
       * scrollwheel pass through to the snippet. */
      .snippet-frame {
        position: relative;
        margin: var(--space-3) 0 0 0;
      }
      .snippet-frame::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        height: 2.4em;
        pointer-events: none;
        background: linear-gradient(
          to bottom,
          color-mix(in srgb, var(--color-bg-inset) 0%, transparent),
          var(--color-bg-inset)
        );
        border-bottom-left-radius: var(--radius-md);
        border-bottom-right-radius: var(--radius-md);
      }
      .snippet {
        margin: 0;
        padding: var(--space-3);
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-muted);
        border-radius: var(--radius-md);
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        line-height: 1.5;
        max-height: 12em;
        overflow: auto;
        white-space: pre;
        color: var(--color-text-primary);
      }
    `,
  ],
})
export class EventToolComponent {
  readonly event = input.required<ToolCardEvent>();

  protected readonly icon = computed(() => {
    const name = this.event().toolName.split('(')[0];
    return TOOL_ICON[name] ?? '⚙';
  });

  protected readonly shouldShowSnippet = computed<boolean>(() => {
    const ev = this.event();
    if (ev.status === 'error') return true;
    /* Match `Bash(*)`/`Bash(git:*)` plus the bare `Bash` form. */
    const baseName = ev.toolName.split('(')[0];
    return SNIPPET_TOOLS.has(baseName);
  });

  protected elapsedLabel(): string | null {
    const ms = this.event().elapsedMs;
    if (ms === undefined) return null;
    return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
  }
}
