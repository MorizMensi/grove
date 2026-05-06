/**
 * Chat service — the seam between the Angular components and the
 * `/api/chat/*` HTTP + SSE backend.
 *
 * The `streamSession` / `replaySession` Observables emit a fresh
 * `ReducerState` after every incoming frame. State is folded by
 * `chat-stream.reducer.ts`, so consumers see the cooked
 * `RenderEvent[]` plus partial header — no stream-JSON ever escapes
 * this module.
 *
 * EventSource creation goes through an injectable factory so Karma
 * specs can stub the SSE wire without standing up a real server.
 */
import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';
import type {
  AskUserOutput,
  ChatSessionSummary,
  PermissionMode,
} from '@shared/types/chat';

import {
  initialState,
  reduce,
  type ReducerState,
  type StreamFrame,
} from './chat-stream.reducer';

/* ── Public types ────────────────────────────────────────────────── */

export interface StartSessionResponse {
  sessionId: string;
}

/**
 * The wire body for `POST /api/chat/sessions`. Spec §"HTTP surface"
 * line 366: `{ prompt, cwd, mode, allowedTools, disallowedTools?,
 * systemPromptAddendum? }`. The client assembles `prompt` from the
 * canvas via `assemblePrompt()` before calling here — the service
 * is intentionally a thin HTTP wrapper, not a state-shaping layer.
 */
export interface StartChatRequest {
  prompt: string;
  role: string;
  mode: PermissionMode;
  cwd: string;
  allowedTools: readonly string[];
  disallowedTools?: readonly string[];
  systemPromptAddendum?: string;
}

export interface CwdListing {
  cwds: readonly string[];
  default: string;
}

/** Minimal EventSource shape — kept narrow so tests can supply a stub. */
export interface EventSourceLike {
  addEventListener(
    type: string,
    listener: (ev: MessageEvent) => void,
  ): void;
  close(): void;
  onmessage: ((ev: MessageEvent) => void) | null;
  onerror: ((ev: Event) => void) | null;
}

export type EventSourceFactory = (url: string) => EventSourceLike;

/* ── Service ─────────────────────────────────────────────────────── */

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private esFactory: EventSourceFactory = (url) =>
    new EventSource(url) as unknown as EventSourceLike;

  /**
   * Per-session checkpoint for SSE resume. Spec §Frontend line 737
   * promises `streamSession` resumes via `Last-Event-ID`. The browser
   * EventSource sets the header automatically *only* on its own
   * auto-reconnect path. A deliberate close + reopen (route change,
   * navigate-away-and-back) starts a fresh request — we capture the
   * id from each frame and replay it as `?lastEventId=N` on the next
   * subscribe so the server can pick up where we left off.
   */
  private readonly lastEventIds = new Map<string, string>();

  /** Test seam — Karma swaps this for a stub factory. */
  setEventSourceFactory(factory: EventSourceFactory): void {
    this.esFactory = factory;
  }

  /** Test seam — drop the resume checkpoints (used in beforeEach). */
  clearResumeState(): void {
    this.lastEventIds.clear();
  }

  /* ── Lifecycle ─────────────────────────────────────────────────── */

  startSession(req: StartChatRequest): Observable<StartSessionResponse> {
    return this.http.post<StartSessionResponse>('/api/chat/sessions', req);
  }

  abortSession(id: string): Observable<void> {
    return this.http.post<void>(
      `/api/chat/sessions/${encodeURIComponent(id)}/abort`,
      null,
    );
  }

  /**
   * Resolve a pending grove-ask question. Wire shape per design
   * §"HTTP surface" / §"Wire flow end-to-end":
   *
   *   body: { questionId: string, answer: AskUserOutput }
   *   AskUserOutput = { answers: Record<string,string|string[]>, cancelled?: boolean }
   *
   * Keys in `answers` are the original question texts; values are
   * `string` for single-select / typed-text picks, `string[]` for
   * multi-select. The model never sees the `{selected, typed}`
   * decomposition — the modal flattens to AskUserOutput before
   * emitting.
   */
  answer(
    id: string,
    questionId: string,
    answer: AskUserOutput,
  ): Observable<void> {
    return this.http.post<void>(
      `/api/chat/sessions/${encodeURIComponent(id)}/answer`,
      { questionId, answer },
    );
  }

  /* ── Lists ─────────────────────────────────────────────────────── */

  listSessions(): Observable<readonly ChatSessionSummary[]> {
    return this.http.get<readonly ChatSessionSummary[]>(
      '/api/chat/sessions',
    );
  }

  listCwds(): Observable<CwdListing> {
    return this.http.get<CwdListing>('/api/chat/cwds');
  }

  /* ── Streaming ─────────────────────────────────────────────────── */

  streamSession(id: string): Observable<ReducerState> {
    const base = `/api/chat/sessions/${encodeURIComponent(id)}/stream`;
    const checkpoint = this.lastEventIds.get(id);
    const url = checkpoint
      ? `${base}?lastEventId=${encodeURIComponent(checkpoint)}`
      : base;
    return this.openSse(url, id);
  }

  replaySession(id: string): Observable<ReducerState> {
    /* /log dumps the whole JSONL cache; the file is finite and cheap
     * to re-read, so resume-from-checkpoint isn't useful here. Pass
     * an empty session id so the captured lastEventId from a live
     * stream doesn't bleed across to a replay. */
    return this.openSse(
      `/api/chat/sessions/${encodeURIComponent(id)}/log`,
      '',
    );
  }

  /* ── Helpers ───────────────────────────────────────────────────── */

  private openSse(url: string, sessionId: string): Observable<ReducerState> {
    return new Observable<ReducerState>((subscriber) => {
      const es = this.esFactory(url);
      let state: ReducerState = initialState;

      const captureCheckpoint = (ev: MessageEvent): void => {
        if (sessionId && ev.lastEventId) {
          this.lastEventIds.set(sessionId, ev.lastEventId);
        }
      };

      const onFrame = (frame: StreamFrame): void => {
        state = reduce(state, frame);
        subscriber.next(state);
      };

      const messageListener = (ev: MessageEvent): void => {
        captureCheckpoint(ev);
        try {
          const frame = JSON.parse(ev.data) as StreamFrame;
          onFrame(frame);
        } catch {
          /* Malformed frame — drop. The wire format is server-controlled
           * and a parse failure means the surface is broken; surfacing
           * a UI error here would be noisier than ignoring. */
        }
      };

      const namedListener =
        (type: 'status' | 'question' | 'answer') =>
        (ev: MessageEvent) => {
          captureCheckpoint(ev);
          try {
            const data = JSON.parse(ev.data) as Record<string, unknown>;
            onFrame({ type, ...(data as object) } as StreamFrame);
          } catch {
            /* see messageListener */
          }
        };

      es.onmessage = messageListener;
      es.addEventListener('status', namedListener('status'));
      es.addEventListener('question', namedListener('question'));
      es.addEventListener('answer', namedListener('answer'));
      es.onerror = (): void => {
        /* EventSource auto-reconnects; we do not propagate transient
         * errors. If the run actually failed, the server will have sent
         * a status frame already. */
      };

      return () => es.close();
    });
  }

}

/* Re-export for consumers that want to consume reducer state directly
 * without reaching across into the reducer module. */
export type { ReducerState } from './chat-stream.reducer';
export { initialState } from './chat-stream.reducer';

/* Provide a single-element observable for tests / SSR — not used in
 * production code paths. */
export const EMPTY_REDUCER_STATE$ = of(initialState);
