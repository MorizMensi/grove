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

const MIN_WIDTH = 360;
const MAX_WIDTH_RATIO = 0.85;
const DEFAULT_WIDTH = 720;
const WIDTH_KEY = 'grove.chat.drawerWidth';

/**
 * Docked chat panel. Anchored to the right edge of the viewport with a
 * user-resizable left handle; while open it pushes the document shell
 * into the remaining width via `--chat-drawer-width` so browsing
 * continues alongside chat (no backdrop, no overlay).
 *
 * Owns the orchestration that previously lived in `ChatShellComponent`:
 * ChatService subscriptions, derivation of header/events/mode, and
 * run/abort/answer wiring. The store is app-scoped so closing the
 * panel does not abort an in-flight run.
 */
@Component({
  selector: 'grove-chat-drawer',
  standalone: true,
  imports: [SessionListComponent, RunViewComponent, PromptBuilderComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <aside
        class="drawer"
        role="complementary"
        aria-label="Chat"
        [style.width.px]="width()"
      >
        <button
          type="button"
          class="resizer"
          aria-label="Resize chat panel"
          aria-orientation="vertical"
          (mousedown)="onResizeStart($event)"
          (keydown)="onResizeKey($event)"
        ></button>

        @if (view() === 'sessions') {
          <header class="hd">
            <h2 class="title">Chat sessions</h2>
            <button
              type="button"
              class="action-btn"
              aria-label="Close chat"
              title="Close"
              (click)="onClose()"
            >
              <i class="bi bi-x-lg" aria-hidden="true"></i>
            </button>
          </header>
          <div class="body sessions">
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
              class="action-btn"
              aria-label="Back to sessions"
              title="Sessions"
              (click)="onBack()"
            >
              <i class="bi bi-chevron-left" aria-hidden="true"></i>
            </button>
            <h2 class="title">{{ activeTitle() }}</h2>
            <button
              type="button"
              class="action-btn"
              aria-label="Close chat"
              title="Close"
              (click)="onClose()"
            >
              <i class="bi bi-x-lg" aria-hidden="true"></i>
            </button>
          </header>
          <div
            class="body active"
            [style.--dock-h.px]="dockHeight()"
          >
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
            <button
              type="button"
              class="row-splitter"
              aria-label="Resize prompt area"
              aria-orientation="horizontal"
              (mousedown)="onDockResizeStart($event)"
              (keydown)="onDockResizeKey($event)"
            ></button>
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
      </aside>
    }
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .drawer {
        position: fixed;
        top: 0;
        right: 0;
        height: 100dvh;
        background: var(--color-bg-page);
        color: var(--color-text-primary);
        border-left: 1px solid var(--color-border-default);
        box-shadow: -2px 0 12px rgba(0, 0, 0, 0.08);
        display: grid;
        grid-template-rows: auto 1fr;
        z-index: 80;
      }
      .resizer {
        position: absolute;
        top: 0;
        left: -3px;
        width: 6px;
        height: 100%;
        background: transparent;
        border: 0;
        padding: 0;
        cursor: ew-resize;
        z-index: 1;
      }
      .resizer:hover,
      .resizer:focus-visible {
        background: var(--color-border-focus);
        opacity: 0.4;
        outline: none;
      }
      .hd {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        /* Mirror the document-shell breadcrumbs row exactly so the
         * two header bars line up to the pixel: same vertical padding,
         * same font-size and color, same bottom border. The tallest
         * content is the action-btn icon (line-height 1) whose box
         * matches the bordered theme/chat button on the document side
         * (1em + 0.5rem padding + 2px border = 26px). */
        padding: var(--space-3) var(--space-4);
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
        background: var(--color-bg-page);
        border-bottom: 1px solid var(--color-border-default);
      }
      .title {
        flex: 1;
        margin: 0;
        font-size: var(--font-size-base);
        font-weight: var(--font-weight-semibold);
        line-height: var(--line-height-normal);
        letter-spacing: -0.01em;
        color: var(--color-text-heading);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .action-btn {
        appearance: none;
        background: transparent;
        border: 1px solid transparent;
        border-radius: var(--radius-sm);
        color: var(--color-text-secondary);
        padding: var(--space-1) var(--space-2);
        cursor: pointer;
        font-size: var(--font-size-base);
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .action-btn:hover {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
      }
      .action-btn:focus-visible {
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
        padding: var(--space-3);
        overflow: hidden;
      }
      .rail {
        display: block;
        flex: 1;
        min-height: 0;
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        background: var(--color-bg-sidebar);
        overflow: hidden;
      }
      .body.active {
        display: grid;
        grid-template-rows: minmax(120px, 1fr) 6px var(--dock-h, 360px);
        padding: var(--space-3) var(--space-4);
        overflow: hidden;
      }
      .history {
        min-height: 0;
        overflow-y: auto;
      }
      .row-splitter {
        appearance: none;
        background: transparent;
        border: 0;
        padding: 0;
        height: 6px;
        cursor: ns-resize;
        border-top: 1px solid var(--color-border-default);
        border-bottom: 1px solid transparent;
      }
      .row-splitter:hover,
      .row-splitter:focus-visible {
        background: var(--color-border-focus);
        opacity: 0.4;
        outline: none;
      }
      .dock {
        min-height: 0;
        padding-top: var(--space-2);
        display: flex;
      }
      .dock > grove-chat-prompt-builder {
        flex: 1;
        min-height: 0;
        min-width: 0;
        display: block;
      }
      .empty-pane {
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        padding: var(--space-5);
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

  protected readonly width = signal<number>(this.readWidth());
  protected readonly dockHeight = this.drawerStore.dockHeight;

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
    effect(() => {
      if (!this.open()) return;
      this.ensureLists();
    });

    effect(() => {
      const id = this.activeSessionId();
      this.refreshStream(id);
    });

    /* Mirror open + width onto a CSS variable so the document shell
     * can reserve real layout space for the panel. */
    effect(() => {
      const w = this.open() ? this.width() : 0;
      document.documentElement.style.setProperty(
        '--chat-drawer-width',
        `${w}px`,
      );
    });

    this.destroyRef.onDestroy(() => {
      document.documentElement.style.setProperty('--chat-drawer-width', '0px');
    });
  }

  private ensureLists(): void {
    if (this.listsLoaded) return;
    if (!this.capabilities.capabilities().supports.chat) return;
    this.listsLoaded = true;

    this.chatService
      .listSessions()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((s) => this.sessions.set(Array.isArray(s) ? s : []));

    this.chatService
      .listCwds()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((res) => {
        const cwds = Array.isArray(res?.cwds) ? res.cwds : [];
        this.cwds.set(cwds);
        this.defaultCwd.set(typeof res?.default === 'string' ? res.default : '');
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
      next: (state) => {
        if (!state) return;
        this.events.set(Array.isArray(state.events) ? state.events : []);
      },
    });
  }

  protected onClose(): void {
    this.drawerStore.close();
  }

  protected onBack(): void {
    this.drawerStore.showSessions();
  }

  @HostListener('document:keydown.escape', ['$event'])
  protected onEsc(event: KeyboardEvent): void {
    if (!this.open()) return;
    /* Only close if no descendant captured Escape first (e.g. an
     * inner question modal). */
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName ?? '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable) {
      return;
    }
    event.preventDefault();
    this.drawerStore.close();
  }

  protected onSelectSession(id: string): void {
    this.drawerStore.selectSession(id);
  }

  protected onNewRun(): void {
    this.drawerStore.startNewRun();
  }

  protected onDockResizeStart(event: MouseEvent): void {
    event.preventDefault();
    const startY = event.clientY;
    const startHeight = this.dockHeight();
    const onMove = (e: MouseEvent) => {
      const delta = startY - e.clientY;
      this.drawerStore.setDockHeight(startHeight + delta);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  protected onDockResizeKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 64 : 16;
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.drawerStore.setDockHeight(this.dockHeight() + step);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.drawerStore.setDockHeight(this.dockHeight() - step);
    }
  }

  protected onResizeStart(event: MouseEvent): void {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = this.width();
    const onMove = (e: MouseEvent) => {
      const delta = startX - e.clientX;
      this.setWidth(startWidth + delta);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      this.writeWidth(this.width());
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  protected onResizeKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 64 : 16;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.setWidth(this.width() + step);
      this.writeWidth(this.width());
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.setWidth(this.width() - step);
      this.writeWidth(this.width());
    } else if (event.key === 'Home') {
      event.preventDefault();
      this.setWidth(MIN_WIDTH);
      this.writeWidth(this.width());
    } else if (event.key === 'End') {
      event.preventDefault();
      this.setWidth(window.innerWidth * MAX_WIDTH_RATIO);
      this.writeWidth(this.width());
    }
  }

  private setWidth(next: number): void {
    const max = Math.max(MIN_WIDTH, window.innerWidth * MAX_WIDTH_RATIO);
    const clamped = Math.min(Math.max(MIN_WIDTH, next), max);
    this.width.set(Math.round(clamped));
  }

  private readWidth(): number {
    try {
      const raw = localStorage.getItem(WIDTH_KEY);
      const n = raw ? parseInt(raw, 10) : NaN;
      if (Number.isFinite(n) && n >= MIN_WIDTH) return n;
    } catch {
      /* ignore */
    }
    return DEFAULT_WIDTH;
  }

  private writeWidth(n: number): void {
    try {
      localStorage.setItem(WIDTH_KEY, String(n));
    } catch {
      /* ignore */
    }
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
