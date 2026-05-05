import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { GroveMarkComponent } from '../../shared/grove-mark/grove-mark.component';
import { ThemeSwitcherComponent } from '../../shared/theme-switcher/theme-switcher.component';
import { PromptBuilderComponent } from './prompt-builder/prompt-builder.component';
import { RunViewComponent } from './run-view/run-view.component';
import { SessionListComponent } from './session-list/session-list.component';
import {
  MOCK_BLOCK_SOURCES,
  MOCK_CANVAS,
  MOCK_CWDS,
  MOCK_DEFAULT_CWD,
  MOCK_LIVE_EVENTS,
  MOCK_PENDING_QUESTION,
  MOCK_RECORDED_EVENTS,
  MOCK_ROLES,
  MOCK_SESSIONS,
  MOCK_TERMINAL_ABORTED,
  MOCK_TERMINAL_ERROR,
  MOCK_TERMINAL_TIMEOUT,
} from './state/mock-data';
import type {
  QuestionEvent,
  RenderEvent,
  RunHeader,
} from '@shared/types/chat';

type DemoMode = 'live' | 'replay' | 'aborted' | 'timeout' | 'error' | 'empty';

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
        <span class="demo-tag" title="UI scaffold with mock data; backend wiring is a future pass">
          mock-data preview
        </span>
        <div class="topbar-actions">
          <a class="link" [routerLink]="['/chat']">Reset</a>
          <app-theme-switcher></app-theme-switcher>
        </div>
      </header>

      <div class="grid">
        <grove-chat-session-list
          class="rail"
          [sessions]="sessions"
          [activeId]="activeSessionId()"
          (select)="onSelectSession($event)"
          (newRun)="onNewRun()"
        ></grove-chat-session-list>

        <section class="builder-pane" aria-label="Prompt builder">
          <grove-chat-prompt-builder
            [roles]="roles"
            [paletteBlocks]="blocks"
            [initialCanvas]="initialCanvas"
            [initialRoleId]="'plan'"
            [cwds]="cwds"
            [initialCwd]="defaultCwd"
            (run)="onRun()"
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
      .demo-tag {
        font-size: var(--font-size-xs);
        font-family: var(--font-mono);
        background: var(--color-warning-bg);
        color: var(--color-warning-text);
        border: 1px solid var(--color-warning-border);
        border-radius: var(--radius-full);
        padding: 2px var(--space-2);
        font-weight: var(--font-weight-medium);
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

  protected readonly roles = MOCK_ROLES;
  protected readonly blocks = MOCK_BLOCK_SOURCES;
  protected readonly initialCanvas = MOCK_CANVAS;
  protected readonly cwds = MOCK_CWDS;
  protected readonly defaultCwd = MOCK_DEFAULT_CWD;
  protected readonly sessions = MOCK_SESSIONS;

  protected readonly activeSessionId = signal<string | null>(null);

  constructor() {
    this.route.paramMap.pipe(takeUntilDestroyed()).subscribe((params) => {
      this.activeSessionId.set(params.get('sessionId'));
    });
  }

  protected readonly mode = computed<DemoMode>(() => {
    const id = this.activeSessionId();
    if (!id) return 'empty';
    if (id === 'live-1') return 'live';
    if (id === 'replay-3') return 'aborted';
    if (id === 'replay-4') return 'error';
    if (id === 'showcase') return 'replay'; /* showcase reuses replay rendering */
    return 'replay';
  });

  protected readonly replayActive = computed(() => {
    const m = this.mode();
    return m !== 'live' && m !== 'empty';
  });

  protected readonly events = computed<readonly RenderEvent[]>(() => {
    switch (this.mode()) {
      case 'live':
        return MOCK_LIVE_EVENTS;
      case 'aborted':
        return [
          ...MOCK_RECORDED_EVENTS.slice(0, 3),
          MOCK_TERMINAL_ABORTED,
        ];
      case 'error':
        return [MOCK_TERMINAL_ERROR];
      case 'empty':
        return [];
      default:
        return MOCK_RECORDED_EVENTS;
    }
  });

  protected readonly liveQuestion = computed<QuestionEvent | null>(() => {
    return this.mode() === 'live' ? MOCK_PENDING_QUESTION : null;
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
    const session = MOCK_SESSIONS.find((s) => s.id === id);
    if (id === 'live-1' && session) {
      return {
        ...session.header,
        status: 'running',
      };
    }
    return session?.header ?? null;
  });

  protected onSelectSession(id: string): void {
    this.router.navigate(['/chat', id]);
  }

  protected onNewRun(): void {
    this.router.navigate(['/chat']);
  }

  protected onRun(): void {
    /* Mock-only: pretend a new session started and jump to live. */
    this.router.navigate(['/chat', 'live-1']);
  }

  protected onAbort(): void {
    /* Mock-only: switch the live demo to its aborted analogue. */
    this.router.navigate(['/chat', 'replay-3']);
  }

  protected onAnswered(_payload: {
    id: string;
    answers: Record<string, { selected: string[]; typed?: string }>;
  }): void {
    /* Mock-only: do nothing. The modal closes itself. */
  }
}
