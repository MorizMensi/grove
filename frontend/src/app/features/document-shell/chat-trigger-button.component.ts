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
 */
@Component({
  selector: 'grove-chat-trigger-button',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (capabilities.capabilities().supports.chat) {
      <button
        class="action-btn"
        type="button"
        [attr.aria-expanded]="open()"
        aria-label="Open chat"
        title="Chat"
        (click)="onToggle()"
      >
        <i class="bi bi-chat-square-text" aria-hidden="true"></i>
      </button>
    }
  `,
  styles: [
    `
      :host { display: contents; }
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
