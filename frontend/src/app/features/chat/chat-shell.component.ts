import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';

import { GroveMarkComponent } from '../../shared/grove-mark/grove-mark.component';
import { ThemeSwitcherComponent } from '../../shared/theme-switcher/theme-switcher.component';
import { PromptBuilderComponent } from './prompt-builder/prompt-builder.component';
import { RunViewComponent } from './run-view/run-view.component';
import { SessionListComponent } from './session-list/session-list.component';
import { ChatService } from '../../core/services/chat.service';
import { assemblePrompt } from './prompt-builder/assemble-prompt';
import { RolesStore } from './state/roles.store';
import { ChatStorageModalComponent } from './chat-storage-modal.component';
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
 * Route shell for /chat. Composes the session rail, prompt builder,
 * and run view in a 3-column layout. Drives every visual state from
 * mock-data so the page exercises the full design vocabulary.
 *
 * The :sessionId param drives which mock session is active in the rail
 * and what the run view shows. Special ids:
 *   - "live-1"       → streaming-in-flight + pending question modal
 *   - "replay-1"     → recorded full run (every event kind)
 *   - "replay-3"     → aborted terminal card
 *   - "replay-4"     → error terminal card
 *   - "showcase"     → narrow demo: terminal cards + isolated atoms
 *   - (none)         → empty state, no active session
 */
@Component({
  selector: 'grove-chat-shell',
  standalone: true,
  imports: [
    RouterLink,
    GroveMarkComponent,
    ThemeSwitcherComponent,
    SessionListComponent,
    PromptBuilderComponent,
    RunViewComponent,
    ChatStorageModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="shell">
      <header class="topbar">
        <a class="brand" [routerLink]="['/']" aria-label="Back to wiki">
          <grove-mark width="20" height="20"></grove-mark>
          <span class="brand-name">Grove</span>
          <span class="sep" aria-hidden="true">/</span>
          <span class="page">chat</span>
        </a>
        <div class="topbar-actions">
          <a class="link" [routerLink]="['/chat']">Reset</a>
          <button
            type="button"
            class="link"
            (click)="storageOpen.set(true)"
            title="Export or import roles, blocks, and drafts"
          >
            Backup
          </button>
          <app-theme-switcher></app-theme-switcher>
        </div>
      </header>

      @if (storageOpen()) {
        <grove-chat-storage-modal
          (close)="storageOpen.set(false)"
        ></grove-chat-storage-modal>
      }

      <div class="grid">
        <grove-chat-session-list
          class="rail"
          [sessions]="sessions()"
          [activeId]="activeSessionId()"
          (select)="onSelectSession($event)"
          (newRun)="onNewRun()"
        ></grove-chat-session-list>

        <section class="builder-pane" aria-label="Prompt builder">
          <grove-chat-prompt-builder
            [initialRoleId]="'plan'"
            [cwds]="cwds()"
            [initialCwd]="defaultCwd()"
            (run)="onRun($event)"
          ></grove-chat-prompt-builder>
        </section>

        <section class="run-pane" aria-label="Run view">
          @if (mode() === 'empty') {
            <div class="empty-pane">
              <p class="big">No session selected.</p>
              <p>
                Pick a recent session from the rail, or compose a new
                prompt and hit <kbd>Run</kbd> to start one.
              </p>
              <p>
                Try
                <a [routerLink]="['/chat', 'live-1']">live</a> ·
                <a [routerLink]="['/chat', 'replay-1']">replay</a> ·
                <a [routerLink]="['/chat', 'replay-3']">aborted</a> ·
                <a [routerLink]="['/chat', 'replay-4']">error</a> ·
                <a [routerLink]="['/chat', 'showcase']">showcase</a>.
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
        </section>
      </div>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        background: var(--color-bg-page);
        color: var(--color-text-primary);
        min-height: 100vh;
      }
      .shell {
        display: flex;
        flex-direction: column;
        min-height: 100vh;
      }
      .topbar {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-6);
        border-bottom: 1px solid var(--color-border-default);
        background: var(--color-bg-surface);
      }
      .brand {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        text-decoration: none;
        color: var(--color-text-heading);
        font-weight: var(--font-weight-semibold);
        letter-spacing: -0.01em;
      }
      .brand-name {
        font-size: var(--font-size-base);
      }
      .sep {
        color: var(--color-text-muted);
      }
      .page {
        color: var(--color-text-secondary);
      }
      .topbar-actions {
        display: inline-flex;
        gap: var(--space-3);
        align-items: center;
        margin-left: auto;
      }
      .link {
        color: var(--color-text-link);
        text-decoration: none;
        font-size: var(--font-size-sm);
        background: transparent;
        border: 0;
        padding: 0;
        cursor: pointer;
        font: inherit;
      }
      .link:hover {
        text-decoration: underline;
      }
      .grid {
        flex: 1;
        display: grid;
        grid-template-columns: 260px minmax(420px, 1fr) minmax(420px, 1.4fr);
        gap: var(--space-6);
        padding: var(--space-6);
        min-height: 0;
      }
      @media (max-width: 1279px) {
        .grid {
          grid-template-columns: 220px minmax(380px, 1fr) minmax(380px, 1.4fr);
          gap: var(--space-4);
          padding: var(--space-4);
        }
      }
      @media (max-width: 1023px) {
        .grid {
          grid-template-columns: 1fr;
        }
        .rail {
          display: none;
        }
      }
      .rail {
        min-height: 0;
        border-radius: var(--radius-lg);
        overflow: hidden;
        background: var(--color-bg-sidebar);
        border: 1px solid var(--color-border-default);
      }
      .builder-pane,
      .run-pane {
        min-height: 0;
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
      .empty-pane p {
        margin: 0 0 var(--space-2) 0;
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
export class ChatShellComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly chatService = inject(ChatService);
  private readonly rolesStore = inject(RolesStore);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly storageOpen = signal<boolean>(false);

  protected readonly sessions = signal<readonly ChatSessionSummary[]>([]);
  protected readonly cwds = signal<readonly string[]>([]);
  protected readonly defaultCwd = signal<string>('');
  protected readonly activeSessionId = signal<string | null>(null);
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
    /* Show the most recent unresolved question, if any. */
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

  private streamSub: Subscription | null = null;

  constructor() {
    this.chatService
      .listSessions()
      .pipe(takeUntilDestroyed())
      .subscribe((s) => this.sessions.set(s));

    this.chatService
      .listCwds()
      .pipe(takeUntilDestroyed())
      .subscribe(({ cwds, default: def }) => {
        this.cwds.set(cwds);
        this.defaultCwd.set(def);
      });

    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      const id = params.get('sessionId');
      this.activeSessionId.set(id);
      this.refreshStream(id);
    });
  }

  private refreshStream(id: string | null): void {
    this.streamSub?.unsubscribe();
    this.streamSub = null;
    this.events.set([]);
    if (!id) return;
    const stream$ =
      id === 'live-1'
        ? this.chatService.streamSession(id)
        : this.chatService.replaySession(id);
    /* The service emits the cumulative ReducerState after every frame,
     * with the events array already folded for tool_use_id matching.
     * The shell mirrors `state.events` 1:1 — no per-event accumulation
     * here. */
    this.streamSub = stream$.subscribe({
      next: (state) => this.events.set(state.events),
    });
  }

  protected onSelectSession(id: string): void {
    this.router.navigate(['/chat', id]);
  }

  protected onNewRun(): void {
    this.router.navigate(['/chat']);
  }

  protected onRun(spec: PromptSpec): void {
    /* Resolve the role id to its full record so the assembler has the
     * prefix and the wire body can carry disallowedTools +
     * systemPromptAddendum. The role on the client is the single
     * source of truth for those fields per spec §"No server-side
     * preset registry". */
    const role = this.rolesStore.roles().find((r) => r.id === spec.role) ?? null;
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
      .subscribe(({ sessionId }) => this.router.navigate(['/chat', sessionId]));
  }

  protected onAbort(): void {
    const id = this.activeSessionId();
    if (!id) return;
    this.chatService
      .abortSession(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        /* Mock-only fallback: navigate to the aborted analogue so the
         * visual demo shows a terminal card. The real backend will
         * push a status frame on its own. */
        this.router.navigate(['/chat', 'replay-3']);
      });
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
        /* Spec §"Wire flow end-to-end" edge case 2: a cancelled
         * answer from the modal is the user's "skip & abort" intent;
         * after delivering `{cancelled: true}` to the agent we also
         * trigger the SIGINT chain so the run ends. */
        if (payload.answer.cancelled === true) {
          this.chatService
            .abortSession(id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe();
        }
      });
  }
}
