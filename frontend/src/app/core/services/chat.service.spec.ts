import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';

import { ChatService, type EventSourceLike } from './chat.service';
import type { ReducerState } from './chat-stream.reducer';
import type { ChatSessionSummary } from '@shared/types/chat';

/* ── Stub EventSource ────────────────────────────────────────────── */

class FakeEventSource implements EventSourceLike {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  readonly listeners: Record<string, Array<(ev: MessageEvent) => void>> = {};
  closed = false;

  constructor(public readonly url: string) {}

  addEventListener(type: string, listener: (ev: MessageEvent) => void): void {
    (this.listeners[type] ??= []).push(listener);
  }

  close(): void {
    this.closed = true;
  }

  /** Test helper: simulate a default 'message' event with an optional
   *  `lastEventId` (the SSE id: line as exposed to the client). */
  push(data: unknown, lastEventId?: string): void {
    this.onmessage?.(
      new MessageEvent('message', {
        data: JSON.stringify(data),
        ...(lastEventId !== undefined ? { lastEventId } : {}),
      }),
    );
  }

  /** Test helper: simulate a named event. */
  pushNamed(type: string, data: unknown, lastEventId?: string): void {
    const listeners = this.listeners[type] ?? [];
    const ev = new MessageEvent(type, {
      data: JSON.stringify(data),
      ...(lastEventId !== undefined ? { lastEventId } : {}),
    });
    for (const l of listeners) l(ev);
  }
}

describe('ChatService', () => {
  let service: ChatService;
  let httpMock: HttpTestingController;
  let lastEs: FakeEventSource | null = null;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(ChatService);
    httpMock = TestBed.inject(HttpTestingController);
    lastEs = null;
    service.setEventSourceFactory((url) => {
      lastEs = new FakeEventSource(url);
      return lastEs;
    });
    service.clearResumeState();
  });

  afterEach(() => httpMock.verify());

  /* ── HTTP routes ───────────────────────────────────────────────── */

  it('listSessions hits GET /api/chat/sessions', () => {
    const received: ChatSessionSummary[] = [];
    service.listSessions().subscribe((s) => received.push(...s));
    const req = httpMock.expectOne('/api/chat/sessions');
    expect(req.request.method).toBe('GET');
    req.flush([]);
    expect(received).toEqual([]);
  });

  it('listCwds hits GET /api/chat/cwds', () => {
    const captured: Array<{ cwds: readonly string[]; default: string }> = [];
    service.listCwds().subscribe((l) => captured.push(l));
    const req = httpMock.expectOne('/api/chat/cwds');
    req.flush({ cwds: ['/a'], default: '/a' });
    expect(captured.length).toBe(1);
    expect(captured[0].cwds).toEqual(['/a']);
    expect(captured[0].default).toBe('/a');
  });

  it('startSession POSTs the assembled wire body and returns the new sessionId', () => {
    let id = '';
    service
      .startSession({
        prompt: 'do the thing',
        role: 'plan',
        mode: 'plan',
        cwd: '/work',
        allowedTools: ['Read', 'Grep'],
      })
      .subscribe((r) => (id = r.sessionId));
    const req = httpMock.expectOne('/api/chat/sessions');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.prompt).toBe('do the thing');
    expect(req.request.body.role).toBe('plan');
    expect(req.request.body.mode).toBe('plan');
    expect(req.request.body.cwd).toBe('/work');
    expect(req.request.body.allowedTools).toEqual(['Read', 'Grep']);
    req.flush({ sessionId: 'mock-7' });
    expect(id).toBe('mock-7');
  });

  it('startSession forwards optional disallowedTools + systemPromptAddendum', () => {
    service
      .startSession({
        prompt: 'go',
        role: 'plan',
        mode: 'plan',
        cwd: '/work',
        allowedTools: ['Read'],
        disallowedTools: ['Bash'],
        systemPromptAddendum: 'Be concise.',
      })
      .subscribe();
    const req = httpMock.expectOne('/api/chat/sessions');
    expect(req.request.body.disallowedTools).toEqual(['Bash']);
    expect(req.request.body.systemPromptAddendum).toBe('Be concise.');
    req.flush({ sessionId: 'mock-7' });
  });

  it('abortSession POSTs to /abort', () => {
    service.abortSession('mock-7').subscribe();
    const req = httpMock.expectOne('/api/chat/sessions/mock-7/abort');
    expect(req.request.method).toBe('POST');
    req.flush(null);
  });

  it('answer POSTs questionId + AskUserOutput per spec', () => {
    service.answer('mock-7', 'q-1', { answers: { 'go?': 'yes' } }).subscribe();
    const req = httpMock.expectOne('/api/chat/sessions/mock-7/answer');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.questionId).toBe('q-1');
    expect(req.request.body.answer.answers['go?']).toBe('yes');
    req.flush(null);
  });

  it('answer wires multi-select arrays through verbatim', () => {
    service
      .answer('mock-7', 'q-1', { answers: { 'pick?': ['A', 'B'] } })
      .subscribe();
    const req = httpMock.expectOne('/api/chat/sessions/mock-7/answer');
    expect(req.request.body.answer.answers['pick?']).toEqual(['A', 'B']);
    req.flush(null);
  });

  it('answer forwards AskUserOutput.cancelled when set', () => {
    service
      .answer('mock-7', 'q-1', {
        answers: { 'go?': 'no' },
        cancelled: true,
      })
      .subscribe();
    const req = httpMock.expectOne('/api/chat/sessions/mock-7/answer');
    expect(req.request.body.answer.cancelled).toBeTrue();
    req.flush(null);
  });

  /* ── Stream / replay via EventSource ───────────────────────────── */

  it('streamSession opens an SSE on /stream', () => {
    service.streamSession('s-1').subscribe();
    expect(lastEs).not.toBeNull();
    expect(lastEs!.url).toBe('/api/chat/sessions/s-1/stream');
  });

  it('replaySession opens an SSE on /log', () => {
    service.replaySession('s-1').subscribe();
    expect(lastEs!.url).toBe('/api/chat/sessions/s-1/log');
  });

  it('feeds default-event frames through the reducer', () => {
    let state: ReducerState | null = null;
    service.streamSession('s-1').subscribe((s) => (state = s));

    lastEs!.push({
      type: 'system',
      subtype: 'init',
      cwd: '/work',
      permissionMode: 'plan',
    });
    expect(state!.header.cwd).toBe('/work');

    lastEs!.push({
      type: 'assistant',
      message: { id: 'asst-1', content: [{ type: 'text', text: 'hi' }] },
    });
    expect(state!.events.length).toBe(1);
    const ev = state!.events[0];
    expect(ev.kind).toBe('text');
  });

  it('folds named status frames into terminal events', () => {
    let state: ReducerState | null = null;
    service.streamSession('s-1').subscribe((s) => (state = s));
    lastEs!.pushNamed('status', { state: 'aborted', message: 'user pressed stop' });
    const last = state!.events[state!.events.length - 1];
    expect(last.kind).toBe('terminal');
    if (last.kind === 'terminal') {
      expect(last.status).toBe('aborted');
      expect(last.message).toBe('user pressed stop');
    }
  });

  it('folds named question frames', () => {
    let state: ReducerState | null = null;
    service.streamSession('s-1').subscribe((s) => (state = s));
    lastEs!.pushNamed('question', {
      id: 'q-1',
      payload: [
        {
          question: 'go?',
          header: 'go',
          multiSelect: false,
          options: [{ label: 'yes', description: '' }],
        },
      ],
    });
    const ev = state!.events[0];
    expect(ev.kind).toBe('question');
    if (ev.kind === 'question') expect(ev.id).toBe('q-1');
  });

  it('closes the SSE on unsubscribe', () => {
    const sub = service.streamSession('s-1').subscribe();
    expect(lastEs!.closed).toBeFalse();
    sub.unsubscribe();
    expect(lastEs!.closed).toBeTrue();
  });

  it('streamSession resubscribe carries lastEventId via the ?lastEventId query', () => {
    /* First subscribe → no checkpoint yet → plain URL. */
    const sub1 = service.streamSession('s-1').subscribe();
    expect(lastEs!.url).toBe('/api/chat/sessions/s-1/stream');

    /* Server sends two frames; the second carries SSE id "7". */
    lastEs!.push({
      type: 'system',
      subtype: 'init',
      cwd: '/work',
      permissionMode: 'plan',
    }, '5');
    lastEs!.push({
      type: 'assistant',
      message: { id: 'asst-1', content: [{ type: 'text', text: 'hi' }] },
    }, '7');
    sub1.unsubscribe();

    /* Second subscribe to the same session — service appends the
     * captured checkpoint as a query param so the server resumes
     * from after frame 7. */
    service.streamSession('s-1').subscribe();
    expect(lastEs!.url).toBe('/api/chat/sessions/s-1/stream?lastEventId=7');
  });

  it('replaySession does not carry over a streamSession checkpoint', () => {
    /* The /log surface re-reads a finite file; resume-from-checkpoint
     * is undefined for it. A checkpoint captured from /stream must
     * not bleed into /log. */
    const sub1 = service.streamSession('s-1').subscribe();
    lastEs!.push({ type: 'system', subtype: 'init', cwd: '/w' }, '3');
    sub1.unsubscribe();

    service.replaySession('s-1').subscribe();
    expect(lastEs!.url).toBe('/api/chat/sessions/s-1/log');
  });

  it('streamSession isolates checkpoints per sessionId', () => {
    const sub1 = service.streamSession('s-1').subscribe();
    lastEs!.push({ type: 'system', subtype: 'init', cwd: '/w' }, '9');
    sub1.unsubscribe();

    /* A different session id should still get a clean URL — the s-1
     * checkpoint must not leak across. */
    service.streamSession('s-2').subscribe();
    expect(lastEs!.url).toBe('/api/chat/sessions/s-2/stream');
  });

  it('drops malformed frames without erroring out', () => {
    let state: ReducerState | null = null;
    let errored = false;
    service.streamSession('s-1').subscribe({
      next: (s) => (state = s),
      error: () => (errored = true),
    });
    /* Bypass the .push helper to send a non-JSON payload. */
    lastEs!.onmessage?.(new MessageEvent('message', { data: '<<not-json>>' }));
    expect(errored).toBeFalse();
    expect(state).toBeNull(); /* nothing reduced */
  });
});
