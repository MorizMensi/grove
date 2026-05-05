import {
  ChangeDetectionStrategy,
  Component,
  input,
  output,
} from '@angular/core';

import { StatusBadgeComponent } from '../shared-atoms/status-badge.component';
import { CostLineComponent } from '../shared-atoms/cost-line.component';
import { RoleLabelComponent } from '../shared-atoms/role-label.component';
import type { RunHeader } from '@shared/types/chat';

@Component({
  selector: 'grove-chat-run-header',
  standalone: true,
  imports: [StatusBadgeComponent, CostLineComponent, RoleLabelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="hd">
      <grove-chat-status-badge
        [status]="badgeStatus()"
        [customLabel]="header().status"
      ></grove-chat-status-badge>
      <grove-chat-role-label
        [role]="header().role"
        [mode]="header().mode"
        [cwd]="header().cwd"
      ></grove-chat-role-label>
      <span class="elapsed">{{ elapsedLabel() }}</span>
      <grove-chat-cost-line
        class="cost"
        [costUsd]="header().costUsd"
        [tokensIn]="header().tokensIn"
        [tokensOut]="header().tokensOut"
        [cacheTokens]="header().cacheTokens"
      ></grove-chat-cost-line>
      @if (canAbort()) {
        <button type="button" class="abort" (click)="abort.emit()">
          <span aria-hidden="true">✕</span>
          <span>Abort</span>
        </button>
      }
    </header>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .hd {
        display: flex;
        gap: var(--space-3);
        align-items: center;
        padding: var(--space-3) var(--space-4);
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        flex-wrap: wrap;
      }
      .elapsed {
        font-size: var(--font-size-sm);
        font-family: var(--font-mono);
        color: var(--color-text-secondary);
      }
      .cost {
        margin-left: auto;
      }
      .abort {
        appearance: none;
        background: transparent;
        border: 1px solid var(--color-error-border);
        color: var(--color-error-text);
        padding: var(--space-1) var(--space-3);
        border-radius: var(--radius-md);
        font-size: var(--font-size-sm);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
      }
      .abort:hover {
        background: var(--color-error-bg);
      }
      .abort:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
    `,
  ],
})
export class RunHeaderComponent {
  readonly header = input.required<RunHeader>();
  readonly canAbort = input<boolean>(false);
  readonly abort = output<void>();

  protected badgeStatus(): 'pending' | 'running' | 'done' | 'error' | 'aborted' | 'timeout' {
    const s = this.header().status;
    if (s === 'spawned') return 'pending';
    if (s === 'running') return 'running';
    if (s === 'done') return 'done';
    if (s === 'aborted') return 'aborted';
    if (s === 'timeout') return 'timeout';
    return 'error';
  }

  protected elapsedLabel(): string {
    const ms = this.header().durationMs;
    if (ms === undefined || ms < 1000) return `${ms ?? 0}ms`;
    return `${(ms / 1000).toFixed(1)}s`;
  }
}
