import { TestBed } from '@angular/core/testing';
import { fakeAsync, tick } from '@angular/core/testing';
import { toArray } from 'rxjs';

import { ChatService } from './chat.service';
import {
  MOCK_DEFAULT_CWD,
  MOCK_LIVE_EVENTS,
  MOCK_RECORDED_EVENTS,
  MOCK_SESSIONS,
} from '../../features/chat/state/mock-data';
import type { RenderEvent } from '@shared/types/chat';

/** Drain an Observable into an array under fakeAsync, advancing time
 * past every delayed emission. The final flush goes high enough that
 * 200+ paced ticks fit comfortably. */
function collect<T>(source$: import('rxjs').Observable<T>): T[] {
  const collected: T[] = [];
  source$.pipe(toArray()).subscribe((arr) => collected.push(...arr));
  tick(60_000);
  return collected;
}

describe('ChatService', () => {
  let service: ChatService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(ChatService);
  });

  describe('listSessions', () => {
    it('emits the mock session summaries', fakeAsync(() => {
      let received: readonly unknown[] = [];
      service.listSessions().subscribe((s) => (received = s));
      tick(0);
      expect(received).toEqual(MOCK_SESSIONS);
    }));
  });

  describe('listCwds', () => {
    it('emits the mock cwd list with a default', fakeAsync(() => {
      let listing: { cwds: readonly string[]; default: string } | null = null;
      service.listCwds().subscribe((l) => (listing = l));
      tick(0);
      expect(listing!.default).toBe(MOCK_DEFAULT_CWD);
      expect(listing!.cwds.length).toBeGreaterThan(0);
    }));
  });

  describe('startSession', () => {
    it('yields a fresh sessionId for the first call', fakeAsync(() => {
      let id = '';
      service.startSession({ role: 'plan', blocks: [] }).subscribe(
        (r) => (id = r.sessionId),
      );
      tick(0);
      expect(id).toBe('live-1');
    }));

    it('yields incrementally numbered ids on subsequent calls', fakeAsync(() => {
      const ids: string[] = [];
      service.startSession({ role: 'plan', blocks: [] }).subscribe((r) => ids.push(r.sessionId));
      tick(0);
      service.startSession({ role: 'plan', blocks: [] }).subscribe((r) => ids.push(r.sessionId));
      tick(0);
      expect(ids).toEqual(['live-1', 'live-2']);
    }));
  });

  describe('streamSession', () => {
    it('streams the live events plus a pending question', fakeAsync(() => {
      service.startSession({ role: 'plan', blocks: [] }).subscribe();
      tick(0);
      const events = collect<RenderEvent>(service.streamSession('live-1'));
      expect(events.length).toBe(MOCK_LIVE_EVENTS.length + 1);
      const last = events[events.length - 1];
      expect(last.kind).toBe('question');
      if (last.kind === 'question') expect(last.resolved).toBeFalse();
    }));

    it('appends a terminal aborted event when the session was aborted before subscribing', fakeAsync(() => {
      service.startSession({ role: 'plan', blocks: [] }).subscribe();
      tick(0);
      service.abortSession('live-1').subscribe();
      tick(0);
      const events = collect<RenderEvent>(service.streamSession('live-1'));
      const last = events[events.length - 1];
      expect(last.kind).toBe('terminal');
      if (last.kind === 'terminal') expect(last.status).toBe('aborted');
    }));

    it('emits events in declared order', fakeAsync(() => {
      service.startSession({ role: 'plan', blocks: [] }).subscribe();
      tick(0);
      const events = collect<RenderEvent>(service.streamSession('live-1'));
      const liveSlice = events.slice(0, MOCK_LIVE_EVENTS.length);
      expect(liveSlice).toEqual([...MOCK_LIVE_EVENTS]);
    }));
  });

  describe('replaySession', () => {
    it('emits the recorded run for a generic id', fakeAsync(() => {
      const events = collect<RenderEvent>(service.replaySession('replay-1'));
      expect(events).toEqual([...MOCK_RECORDED_EVENTS]);
    }));

    it('truncates and appends an aborted terminal for replay-3', fakeAsync(() => {
      const events = collect<RenderEvent>(service.replaySession('replay-3'));
      expect(events.length).toBe(4);
      const last = events[events.length - 1];
      expect(last.kind).toBe('terminal');
      if (last.kind === 'terminal') expect(last.status).toBe('aborted');
    }));

    it('emits a single error terminal for replay-4', fakeAsync(() => {
      const events = collect<RenderEvent>(service.replaySession('replay-4'));
      expect(events.length).toBe(1);
      const ev = events[0];
      expect(ev.kind).toBe('terminal');
      if (ev.kind === 'terminal') expect(ev.status).toBe('error');
    }));
  });

  describe('answer', () => {
    it('completes without error', fakeAsync(() => {
      let completed = false;
      service
        .answer('live-1', 'q-1', { foo: { selected: ['bar'] } })
        .subscribe({ complete: () => (completed = true) });
      tick(0);
      expect(completed).toBeTrue();
    }));
  });

  describe('abortSession', () => {
    it('completes without error even when the id is unknown', fakeAsync(() => {
      let completed = false;
      service
        .abortSession('does-not-exist')
        .subscribe({ complete: () => (completed = true) });
      tick(0);
      expect(completed).toBeTrue();
    }));
  });
});
