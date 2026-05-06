import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
} from '@angular/core';

import { RunHeaderComponent } from '../run-atoms/run-header.component';
import { EventListComponent } from '../run-atoms/event-list.component';
import { QuestionModalComponent } from '../run-atoms/question-modal.component';
import type {
  AskUserOutput,
  QuestionEvent,
  RenderEvent,
  RunHeader,
} from '@shared/types/chat';

@Component({
  selector: 'grove-chat-run-view',
  standalone: true,
  imports: [RunHeaderComponent, EventListComponent, QuestionModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="run">
      @if (header(); as h) {
        <grove-chat-run-header
          [header]="h"
          [canAbort]="!replay() && (h.status === 'running' || h.status === 'spawned')"
          (abort)="abort.emit()"
        ></grove-chat-run-header>
      }
      <grove-chat-event-list [events]="events()"></grove-chat-event-list>

      @if (showLiveModal()) {
        <grove-chat-question-modal
          [event]="liveQuestion()!"
          [sessionId]="sessionId()"
          (answer)="onAnswer($event)"
          (cancel)="onCancelLive()"
        ></grove-chat-question-modal>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .run {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
    `,
  ],
})
export class RunViewComponent {
  private readonly hostRef: ElementRef<HTMLElement> = inject(ElementRef);

  readonly header = input<RunHeader | null>(null);
  readonly events = input.required<readonly RenderEvent[]>();
  readonly replay = input<boolean>(false);
  readonly liveQuestion = input<QuestionEvent | null>(null);
  readonly sessionId = input<string>('');

  readonly abort = output<void>();
  /**
   * `questionId` + `answer` mirror the spec's POST /answer body shape;
   * the shell forwards both to ChatService.answer() unchanged.
   */
  readonly answered = output<{ questionId: string; answer: AskUserOutput }>();

  /** local toggle so the demo can dismiss the modal without backend */
  protected readonly modalDismissed = signal(false);
  protected readonly showLiveModal = computed(
    () => !this.replay() && this.liveQuestion() !== null && !this.modalDismissed(),
  );

  protected onAnswer(answer: AskUserOutput): void {
    const q = this.liveQuestion();
    if (!q) return;
    this.modalDismissed.set(true);
    this.answered.emit({ questionId: q.id, answer });
    this.restoreFocusToBadge();
  }

  protected onCancelLive(): void {
    this.modalDismissed.set(true);
    this.restoreFocusToBadge();
  }

  /**
   * Spec §Accessibility — the question modal restores focus on close
   * to the run-header status badge. Live questions have no triggering
   * element on the page (the modal opens from an SSE frame), so the
   * shared modal's generic `previouslyFocused` restore lands on
   * whatever the user happened to be clicking when the question
   * arrived — useless. Defer to the next microtask so the modal's
   * own ngOnDestroy focus-restore runs first; this overrides it.
   */
  private restoreFocusToBadge(): void {
    queueMicrotask(() => {
      const badge = this.hostRef.nativeElement.querySelector<HTMLElement>(
        'grove-chat-run-header .badge',
      );
      badge?.focus();
    });
  }
}
