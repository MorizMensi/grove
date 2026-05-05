/**
 * Chat service — the seam between the Angular components and the
 * future `/api/chat/*` HTTP + SSE backend.
 *
 * v1 implementation reads from `mock-data.ts` and pretends to be HTTP
 * + EventSource. Streaming routes release events on a small interval so
 * the streaming caret has something to render against. The Observable
 * surface intentionally matches the eventual shape of the real service:
 * Phase 4 swaps the mocks for `HttpClient` / `EventSource` without
 * touching component code.
 */
import { Injectable, signal } from '@angular/core';
import {
  Observable,
  concat,
  defer,
  delay,
  from,
  of,
  shareReplay,
  take,
} from 'rxjs';
import type {
  ChatSessionSummary,
  PromptSpec,
  QuestionAnswer,
  QuestionEvent,
  RenderEvent,
} from '@shared/types/chat';

import {
  MOCK_CWDS,
  MOCK_DEFAULT_CWD,
  MOCK_LIVE_EVENTS,
  MOCK_PENDING_QUESTION,
  MOCK_RECORDED_EVENTS,
  MOCK_SESSIONS,
  MOCK_TERMINAL_ABORTED,
  MOCK_TERMINAL_ERROR,
} from '../../features/chat/state/mock-data';

/* ── Public types ────────────────────────────────────────────────── */

export interface StartSessionResponse {
  sessionId: string;
}

export interface CwdListing {
  cwds: readonly string[];
  default: string;
}

/* ── Defaults / pacing ───────────────────────────────────────────── */

/**
 * Per-event cadence used by the mock streamer. Real SSE will arrive at
 * its own pace; this exists so the streaming caret has something to
 * render against in the visual demo.
 */
const STREAM_TICK_MS = 35;

/* ── Internal session state ──────────────────────────────────────── */

interface MockLiveState {
  sessionId: string;
  /** Set true on first abort so subsequent reads emit the terminal. */
  aborted: boolean;
}

@Injectable({ providedIn: 'root' })
export class ChatService {
  /** in-memory state for live mock sessions, keyed by sessionId */
  private readonly liveById = new Map<string, MockLiveState>();
  private readonly sessionsSignal = signal<readonly ChatSessionSummary[]>(
    MOCK_SESSIONS,
  );

  /** Read-only signal mirror of the in-memory session list. */
  readonly sessions = this.sessionsSignal.asReadonly();

  /* ── Lifecycle ─────────────────────────────────────────────────── */

  startSession(_req: PromptSpec): Observable<StartSessionResponse> {
    const sessionId = this.nextLiveId();
    this.liveById.set(sessionId, { sessionId, aborted: false });
    return of({ sessionId }).pipe(delay(0));
  }

  abortSession(id: string): Observable<void> {
    const state = this.liveById.get(id);
    if (state) state.aborted = true;
    return of(undefined).pipe(delay(0));
  }

  answer(
    _id: string,
    _qid: string,
    _payload: Record<string, QuestionAnswer>,
  ): Observable<void> {
    return of(undefined).pipe(delay(0));
  }

  /* ── Lists ─────────────────────────────────────────────────────── */

  listSessions(): Observable<readonly ChatSessionSummary[]> {
    return of(this.sessionsSignal()).pipe(delay(0), shareReplay(1));
  }

  listCwds(): Observable<CwdListing> {
    return of({ cwds: MOCK_CWDS, default: MOCK_DEFAULT_CWD }).pipe(delay(0));
  }

  /* ── Streaming ─────────────────────────────────────────────────── */

  /**
   * Live SSE-equivalent for a session. For mocks: streams the prepared
   * live events with a small delay between each, then the pending
   * question; if the session was aborted, finishes with a terminal
   * card.
   */
  streamSession(id: string): Observable<RenderEvent> {
    return defer(() => {
      const events = this.liveEventsFor(id);
      return this.pace(events);
    });
  }

  /** Replay finished sessions: emit recorded events at full pace. */
  replaySession(id: string): Observable<RenderEvent> {
    return defer(() => {
      const events = this.replayEventsFor(id);
      return this.pace(events);
    });
  }

  /* ── Mock event picking ────────────────────────────────────────── */

  private liveEventsFor(id: string): readonly RenderEvent[] {
    const state = this.liveById.get(id);
    const base: readonly RenderEvent[] = MOCK_LIVE_EVENTS;
    if (state?.aborted) {
      return [...base, MOCK_TERMINAL_ABORTED];
    }
    /* Pending question at the tail when the live stream is unanswered. */
    return [...base, MOCK_PENDING_QUESTION as QuestionEvent];
  }

  private replayEventsFor(id: string): readonly RenderEvent[] {
    if (id === 'replay-3') {
      return [...MOCK_RECORDED_EVENTS.slice(0, 3), MOCK_TERMINAL_ABORTED];
    }
    if (id === 'replay-4') {
      return [MOCK_TERMINAL_ERROR];
    }
    return MOCK_RECORDED_EVENTS;
  }

  private pace(events: readonly RenderEvent[]): Observable<RenderEvent> {
    if (events.length === 0) return from([]);
    /* Emit the head immediately, then space the tail by STREAM_TICK_MS
     * each. concat waits for each leg to complete before subscribing
     * to the next, so the cadence is observable. */
    const [head, ...tail] = events;
    const headed = of(head);
    const paced = tail.map((ev) =>
      of(ev).pipe(delay(STREAM_TICK_MS), take(1)),
    );
    return concat(headed, ...paced);
  }

  /* ── Helpers ───────────────────────────────────────────────────── */

  private nextLiveId(): string {
    /* Stable enough for tests: count + a fixed prefix. The "live-1"
     * id is what the visual demo route already understands, so use
     * that for the first one. */
    if (!this.liveById.has('live-1')) return 'live-1';
    let i = 2;
    while (this.liveById.has(`live-${i}`)) i++;
    return `live-${i}`;
  }
}
