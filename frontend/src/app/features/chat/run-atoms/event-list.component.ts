import {
  ChangeDetectionStrategy,
  Component,
  input,
} from '@angular/core';

import { EventToolComponent } from './event-tool.component';
import { EventTextComponent } from './event-text.component';
import { EventThinkingComponent } from './event-thinking.component';
import { EventResultComponent } from './event-result.component';
import { EventQuestionComponent } from './event-question.component';
import { EventTerminalComponent } from './event-terminal.component';
import type { RenderEvent } from '@shared/types/chat';

@Component({
  selector: 'grove-chat-event-list',
  standalone: true,
  imports: [
    EventToolComponent,
    EventTextComponent,
    EventThinkingComponent,
    EventResultComponent,
    EventQuestionComponent,
    EventTerminalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ol class="list">
      @for (ev of events(); track ev.id) {
        <li>
          @switch (ev.kind) {
            @case ('tool') {
              <grove-chat-event-tool [event]="ev"></grove-chat-event-tool>
            }
            @case ('text') {
              <grove-chat-event-text [event]="ev"></grove-chat-event-text>
            }
            @case ('thinking') {
              <grove-chat-event-thinking [event]="ev"></grove-chat-event-thinking>
            }
            @case ('result') {
              <grove-chat-event-result [event]="ev"></grove-chat-event-result>
            }
            @case ('question') {
              <grove-chat-event-question [event]="ev"></grove-chat-event-question>
            }
            @case ('terminal') {
              <grove-chat-event-terminal [event]="ev"></grove-chat-event-terminal>
            }
          }
        </li>
      }
    </ol>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
    `,
  ],
})
export class EventListComponent {
  readonly events = input.required<readonly RenderEvent[]>();
}
