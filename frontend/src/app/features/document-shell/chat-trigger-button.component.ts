import {
  ChangeDetectionStrategy,
  Component,
  inject,
} from '@angular/core';

import { CapabilitiesService } from '../../core/services/capabilities.service';
import { ChatDrawerStore } from '../../features/chat/state/chat-drawer.store';

/**
 * Header trigger that opens the chat drawer. Renders only when the
 * server advertises `--allow-chat` in its capabilities; otherwise the
 * surface stays hidden, matching the previous route-level
 * `chatCapability` guard.
 *
 * Visually mirrors the theme switcher (`.switcher-button`) so the
 * pair of header trailing buttons share one chrome.
 */
@Component({
  selector: 'grove-chat-trigger-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (capabilities.capabilities().supports.chat) {
      <button
        type="button"
        class="chat-button"
        [attr.aria-expanded]="open()"
        aria-haspopup="dialog"
        aria-label="Toggle chat panel"
        title="Chat"
        (click)="onToggle()"
      >
        <i class="bi bi-chat-square-text" aria-hidden="true"></i>
      </button>
    }
  `,
  styles: [
    `
      :host {
        position: relative;
        display: inline-flex;
      }
      .chat-button {
        background: transparent;
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        color: var(--color-text-secondary);
        font-size: var(--font-size-base);
        line-height: 1;
        padding: var(--space-1) var(--space-2);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        transition: background-color var(--transition-fast),
                    color var(--transition-fast),
                    border-color var(--transition-fast);
      }
      .chat-button:hover,
      .chat-button[aria-expanded='true'] {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
        border-color: var(--color-border-strong);
      }
      .chat-button:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
    `,
  ],
})
export class ChatTriggerButtonComponent {
  protected readonly capabilities = inject(CapabilitiesService);
  private readonly drawerStore = inject(ChatDrawerStore);
  protected readonly open = this.drawerStore.open;

  protected onToggle(): void {
    this.drawerStore.toggle();
  }
}
