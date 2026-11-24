import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

import type { ToolStatus } from '@shared/types/chat';

@Component({
  selector: 'grove-chat-status-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- tabindex=-1 makes the badge programmatically focusable
         (run-view focuses it on question-modal close per spec
         §Accessibility "restores focus on close to the run-header
         status badge") without putting it in the natural Tab chain. -->
    <span class="badge" [attr.data-status]="status()" tabindex="-1">
      <span class="dot" aria-hidden="true">{{ glyph() }}</span>
      <span class="label">{{ label() }}</span>
    </span>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
      }
      .badge {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
        padding: 0 var(--space-2);
        font-size: var(--font-size-xs);
        font-weight: var(--font-weight-medium);
        border: 1px solid;
        border-radius: var(--radius-full);
        corner-shape: round;
        line-height: 1.6rem;
        font-family: var(--font-mono);
      }
      .badge[data-status='pending'],
      .badge[data-status='running'] {
        background: var(--color-info-bg);
        border-color: var(--color-info-border);
        color: var(--color-info-text);
      }
      .badge[data-status='done'] {
        background: var(--color-success-bg);
        border-color: var(--color-success-border);
        color: var(--color-success-text);
      }
      .badge[data-status='error'] {
        background: var(--color-error-bg);
        border-color: var(--color-error-border);
        color: var(--color-error-text);
      }
      .badge[data-status='aborted'] {
        background: var(--color-warning-bg);
        border-color: var(--color-warning-border);
        color: var(--color-warning-text);
      }
      .dot {
        display: inline-block;
        min-width: 0.9em;
        text-align: center;
      }
      .badge[data-status='running'] .dot {
        animation: spin 800ms linear infinite;
      }
      @keyframes spin {
        from {
          transform: rotate(0deg);
        }
        to {
          transform: rotate(360deg);
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .badge[data-status='running'] .dot {
          animation: none;
        }
      }
    `,
  ],
})
export class StatusBadgeComponent {
  readonly status = input.required<ToolStatus | 'spawned' | 'timeout'>();
  readonly customLabel = input<string | null>(null);

  protected readonly glyph = computed(() => {
    switch (this.status()) {
      case 'done':
        return '✓';
      case 'error':
      case 'timeout':
        return '✕';
      case 'aborted':
        return '⏸';
      case 'running':
        return '◐';
      case 'pending':
      case 'spawned':
      default:
        return '·';
    }
  });

  protected readonly label = computed(() => {
    const explicit = this.customLabel();
    if (explicit !== null) return explicit;
    return this.status();
  });
}
