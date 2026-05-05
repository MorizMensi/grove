import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';

@Component({
  selector: 'grove-chat-run-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="run"
      [disabled]="disabled()"
      [title]="disabledReason() ?? ''"
      (click)="run.emit()"
    >
      <span aria-hidden="true">▶</span>
      <span class="label">{{ label() }}</span>
    </button>
  `,
  styles: [
    `
      :host {
        display: inline-block;
      }
      .run {
        appearance: none;
        background: var(--color-bg-emphasis);
        color: var(--color-text-on-emphasis);
        border: 1px solid var(--color-bg-emphasis);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-4);
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        transition: filter var(--transition-fast);
      }
      .run:hover:not(:disabled) {
        filter: brightness(0.92);
      }
      .run:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .run:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    `,
  ],
})
export class RunButtonComponent {
  readonly label = input<string>('Run');
  readonly disabled = input<boolean>(false);
  readonly disabledReason = input<string | null>(null);
  readonly run = output<void>();
}
