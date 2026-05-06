import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';

import { PromptBuilderComponent } from './prompt-builder/prompt-builder.component';
import { RunViewComponent } from './run-view/run-view.component';
import { SessionListComponent } from './session-list/session-list.component';
import { ChatService } from '../../core/services/chat.service';
import { CapabilitiesService } from '../../core/services/capabilities.service';
import { assemblePrompt } from './prompt-builder/assemble-prompt';
import { RolesStore } from './state/roles.store';
import { ChatDrawerStore } from './state/chat-drawer.store';
import type {
  AskUserOutput,
  ChatSessionSummary,
  PromptSpec,
  QuestionEvent,
  RenderEvent,
  RunHeader,
} from '@shared/types/chat';

type DemoMode = 'live' | 'replay' | 'empty';

/**
 * Slide-over drawer that hosts the chat surface inside the document
 * shell. Owns the orchestration that previously lived in
 * `ChatShellComponent`: ChatService subscriptions, derivation of
 * header/events/mode, and run/abort/answer wiring.
 *
 * The drawer is application-scoped via ChatDrawerStore so closing it
 * does not abort an in-flight run; on reopen, RunViewComponent
 * re-renders the current event log without replay.
 */
@Component({
  selector: 'grove-chat-drawer',
  standalone: true,
  imports: [SessionListComponent, RunViewComponent, PromptBuilderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div
        class="backdrop"
        (click)="onBackdropClick($event)"
        role="presentation"
      >
        <section
          class="drawer"
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="'Chat'"
          (click)="$event.stopPropagation()"
        >
          @if (view() === 'sessions') {
            <header class="hd">
              <h2 class="title">Chat sessions</h2>
              <button
                type="button"
                class="icon-btn"
                aria-label="Close chat"
                title="Close"
                (click)="onClose()"
              >
                <i class="bi bi-x-lg" aria-hidden="true"></i>
              </button>
            </header>
            <div class="body sessions">
              <button
                type="button"
                class="primary"
                (click)="onNewRun()"
              >
                <span aria-hidden="true">＋</span>
                <span>New chat</span>
              </button>
              <grove-chat-session-list
                class="rail"
                [sessions]="sessions()"
                [activeId]="activeSessionId()"
                (select)="onSelectSession($event)"
                (newRun)="onNewRun()"
              ></grove-chat-session-list>
            </div>
          } @else {
            <header class="hd">
              <button
                type="button"
                class="icon-btn"
                aria-label="Back to sessions"
                title="Sessions"
                (click)="onBack()"
              >
                <i class="bi bi-chevron-left" aria-hidden="true"></i>
              </button>
              <h2 class="title">{{ activeTitle() }}</h2>
              <button
                type="button"
                class="icon-btn"
                aria-label="Close chat"
                title="Close"
                (click)="onClose()"
              >
                <i class="bi bi-x-lg" aria-hidden="true"></i>
              </button>
            </header>
            <div class="body active">
              <div class="history">
                @if (mode() === 'empty') {
                  <div class="empty-pane">
                    <p class="big">New chat</p>
                    <p>
                      Compose a prompt below and hit
                      <kbd>Run</kbd> to start a session.
                    </p>
                  </div>
                } @else {
                  <grove-chat-run-view
                    [header]="header()"
                    [events]="events()"
                    [replay]="replayActive()"
                    [liveQuestion]="liveQuestion()"
                    [sessionId]="activeSessionId() ?? ''"
                    (abort)="onAbort()"
                    (answered)="onAnswered($event)"
                  ></grove-chat-run-view>
                }
              </div>
              <div class="dock">
                <grove-chat-prompt-builder
                  [initialRoleId]="'plan'"
                  [cwds]="cwds()"
                  [initialCwd]="defaultCwd()"
                  (run)="onRun($event)"
                ></grove-chat-prompt-builder>
              </div>
            </div>
          }
        </section>
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(0, 0, 0, 0.35);
        z-index: 900;
        display: flex;
        justify-content: flex-end;
      }
      .drawer {
        background: var(--color-bg-page);
        color: var(--color-text-primary);
        width: min(960px, 90vw);
        max-width: 100vw;
        height: 100vh;
        box-shadow: -4px 0 20px rgba(0, 0, 0, 0.2);
        display: grid;
        grid-template-rows: auto 1fr;
        border-left: 1px solid var(--color-border-default);
        animation: slide-in 160ms ease-out;
      }
      @media (prefers-reduced-motion: reduce) {
        .drawer { animation: none; }
      }
      @media (max-width: 768px) {
        .drawer {
          width: 100vw;
        }
      }
      @keyframes slide-in {
        from { transform: translateX(100%); }
        to { transform: translateX(0); }
      }
      .hd {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--color-border-default);
        background: var(--color-bg-surface);
      }
      .title {
        flex: 1;
        margin: 0;
        font-size: var(--font-size-base);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-heading);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .icon-btn {
        appearance: none;
        background: transparent;
        border: 1px solid transparent;
        border-radius: var(--radius-sm);
        color: var(--color-text-secondary);
        padding: 4px 8px;
        cursor: pointer;
        font-size: var(--font-size-base);
      }
      .icon-btn:hover {
        background: var(--color-bg-inset);
        color: var(--color-text-primary);
      }
      .icon-btn:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .body {
        min-height: 0;
        overflow: hidden;
      }
      .body.sessions {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        padding: var(--space-4);
        overflow-y: auto;
      }
      .primary {
        appearance: none;
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        padding: var(--space-3);
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        color: var(--color-text-primary);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
      }
      .primary:hover {
        border-color: var(--color-border-strong);
      }
      .primary:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .rail {
        display: block;
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        background: var(--color-bg-sidebar);
        overflow: hidden;
        min-height: 200px;
      }
      .body.active {
        display: grid;
        grid-template-rows: minmax(160px, 1fr) auto;
        gap: var(--space-3);
        padding: var(--space-4);
        overflow: hidden;
      }
      .history {
        min-height: 0;
        overflow-y: auto;
      }
      .dock {
        border-top: 1px solid var(--color-border-default);
        padding-top: var(--space-3);
        max-height: 55vh;
        overflow-y: auto;
      }
      .empty-pane {
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        padding: var(--space-6);
        color: var(--color-text-secondary);
      }
      .empty-pane .big {
        margin: 0 0 var(--space-2) 0;
        color: var(--color-text-primary);
        font-size: var(--font-size-lg);
        font-weight: var(--font-weight-medium);
      }
      kbd {
        font-family: var(--font-mono);
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-sm);
        padding: 0 var(--space-1);
        font-size: var(--font-size-xs);
      }
    `,
  ],
})
export class ChatDrawerComponent {
  private readonly chatService = inject(ChatService);
  private readonly rolesStore = inject(RolesStore);
  private readonly destroyRef = inject(DestroyRef);
  private readonly drawerStore = inject(ChatDrawerStore);
  private readonly capabilities = inject(CapabilitiesService);

  protected readonly open = this.drawerStore.open;
  protected readonly view = this.drawerStore.view;
  protected readonly activeSessionId = this.drawerStore.activeSessionId;

  protected readonly sessions = signal<readonly ChatSessionSummary[]>([]);
  protected readonly cwds = signal<readonly string[]>([]);
  protected readonly defaultCwd = signal<string>('');
  protected readonly events = signal<readonly RenderEvent[]>([]);

  protected readonly mode = computed<DemoMode>(() => {
    const id = this.activeSessionId();
    if (!id) return 'empty';
    if (id === 'live-1') return 'live';
    return 'replay';
  });

  protected readonly replayActive = computed(() => this.mode() === 'replay');

  protected readonly liveQuestion = computed<QuestionEvent | null>(() => {
    if (this.mode() !== 'live') return null;
    const list = this.events();
    for (let i = list.length - 1; i >= 0; i--) {
      const ev = list[i];
      if (ev.kind === 'question' && !ev.resolved) return ev;
    }
    return null;
  });

  protected readonly header = computed<RunHeader | null>(() => {
    const id = this.activeSessionId();
    if (!id) return null;
    if (id === 'showcase') {
      return {
        role: 'Showcase',
        mode: 'plan',
        cwd: '~/projects/file-viewer',
        status: 'done',
        startedAt: '2026-05-05T12:00:00Z',
        durationMs: 8200,
      };
    }
    const session = this.sessions().find((s) => s.id === id);
    if (id === 'live-1' && session) {
      return { ...session.header, status: 'running' };
    }
    return session?.header ?? null;
  });

  protected readonly activeTitle = computed<string>(() => {
    const h = this.header();
    if (!h) return 'New chat';
    return `${h.role} · ${h.mode}`;
  });

  private streamSub: Subscription | null = null;
  private listsLoaded = false;

  constructor() {
    /* Lazy-load sessions/cwds the first time the drawer opens.
     * Keeps the chat bundle's network footprint zero until the user
     * actually wants chat. */
    effect(() => {
      if (!this.open()) return;
      this.ensureLists();
    });

    /* Restart the SSE stream when the active session changes while the
     * drawer is mounted. The orchestrator is app-scoped so the stream
     * survives close/reopen but it must reset when the user picks a
     * different session. */
    effect(() => {
      const id = this.activeSessionId();
      this.refreshStream(id);
    });
  }

  private ensureLists(): void {
    if (this.listsLoaded) return;
    if (!this.capabilities.capabilities().supports.chat) return;
    this.listsLoaded = true;

    this.chatService
      .listSessions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((s) => this.sessions.set(s));

    this.chatService
      .listCwds()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ cwds, default: def }) => {
        this.cwds.set(cwds);
        this.defaultCwd.set(def);
      });
  }

  private refreshStream(id: string | null): void {
    this.streamSub?.unsubscribe();
    this.streamSub = null;
    this.events.set([]);
    if (!id) return;
    if (!this.capabilities.capabilities().supports.chat) return;
    const stream$ =
      id === 'live-1'
        ? this.chatService.streamSession(id)
        : this.chatService.replaySession(id);
    this.streamSub = stream$.subscribe({
      next: (state) => this.events.set(state.events),
    });
  }

  protected onClose(): void {
    this.drawerStore.close();
  }

  protected onBack(): void {
    this.drawerStore.showSessions();
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target === event.currentTarget) {
      this.drawerStore.close();
    }
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected onEsc(event: KeyboardEvent): void {
    if (!this.open()) return;
    /* Defer to nested modals (e.g. question-modal) which call
     * stopPropagation themselves. */
    event.preventDefault();
    event.stopPropagation();
    this.drawerStore.close();
  }

  protected onSelectSession(id: string): void {
    this.drawerStore.selectSession(id);
  }

  protected onNewRun(): void {
    this.drawerStore.startNewRun();
  }

  protected onRun(spec: PromptSpec): void {
    const role =
      this.rolesStore.roles().find((r) => r.id === spec.role) ?? null;
    const prompt = assemblePrompt(role, spec.blocks, spec.body ?? '');
    this.chatService
      .startSession({
        prompt,
        role: spec.role,
        mode: spec.mode ?? role?.mode ?? 'plan',
        cwd: spec.cwd ?? '',
        allowedTools: spec.allowedTools ?? role?.allowedTools ?? [],
        ...(role?.disallowedTools && role.disallowedTools.length > 0
          ? { disallowedTools: role.disallowedTools }
          : {}),
        ...(role?.systemPromptAddendum
          ? { systemPromptAddendum: role.systemPromptAddendum }
          : {}),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ sessionId }) => this.drawerStore.selectSession(sessionId));
  }

  protected onAbort(): void {
    const id = this.activeSessionId();
    if (!id) return;
    this.chatService
      .abortSession(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  protected onAnswered(payload: {
    questionId: string;
    answer: AskUserOutput;
  }): void {
    const id = this.activeSessionId();
    if (!id) return;
    this.chatService
      .answer(id, payload.questionId, payload.answer)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (payload.answer.cancelled === true) {
          this.chatService
            .abortSession(id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe();
        }
      });
  }
}
