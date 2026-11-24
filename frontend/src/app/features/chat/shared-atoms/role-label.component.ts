import {
  ChangeDetectionStrategy,
  Component,
  input,
} from '@angular/core';

import type { PermissionMode } from '@shared/types/chat';

@Component({
  selector: 'grove-chat-role-label',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="bar">
      <span class="role">{{ role() }}</span>
      <span class="mode">{{ mode() }}</span>
      @if (cwd(); as path) {
        <span class="cwd" [title]="path">{{ pathBasename(path) }}</span>
      }
    </span>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
      }
      .bar {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--font-size-sm);
      }
      .role {
        font-weight: var(--font-weight-medium);
        color: var(--color-text-secondary);
      }
      .mode {
        font-size: var(--font-size-xs);
        font-family: var(--font-mono);
        background: var(--color-bg-active-item);
        color: var(--color-text-link);
        padding: 0 var(--space-2);
        border-radius: var(--radius-full);
        corner-shape: round;
        line-height: 1.4rem;
      }
      .cwd {
        font-size: var(--font-size-xs);
        font-family: var(--font-mono);
        color: var(--color-text-muted);
      }
    `,
  ],
})
export class RoleLabelComponent {
  readonly role = input.required<string>();
  readonly mode = input.required<PermissionMode>();
  readonly cwd = input<string | null | undefined>(null);

  protected pathBasename(p: string): string {
    const parts = p.split('/').filter(Boolean);
    return parts.length === 0 ? p : parts[parts.length - 1];
  }
}
