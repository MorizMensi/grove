import { inject, Injectable, signal, type Signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, of, shareReplay, take, type Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Capabilities {
  platform: string;
  supports: {
    terminal: boolean;
    claude: boolean;
    /** Reflects `--allow-edits` on the server. */
    edits: boolean;
    /** Reflects `--git-commit` on the server. */
    gitCommit: boolean;
    /** Reflects `--allow-chat` on the server. */
    chat: boolean;
  };
}

/**
 * Default before the HTTP call completes. Hides everything that is
 * platform-gated so the UI does not flash a disabled button, and keeps
 * edit affordances hidden until the server confirms the flag is on.
 */
const OPTIMISTIC_DEFAULT: Capabilities = {
  platform: 'unknown',
  supports: {
    terminal: false,
    claude: false,
    edits: false,
    gitCommit: false,
    chat: false,
  },
};

/**
 * Static wiki deployments never gain external-tool or edit
 * capabilities — there is no server to run `open`/`terminal` or
 * accept writes against. Seeded up front so the UI never flashes
 * tool buttons before the (nonexistent) HTTP call.
 */
const WIKI_CAPABILITIES: Capabilities = {
  platform: 'web',
  supports: {
    terminal: false,
    claude: false,
    edits: false,
    gitCommit: false,
    chat: false,
  },
};

@Injectable({ providedIn: 'root' })
export class CapabilitiesService {
  private readonly http = inject(HttpClient);
  private readonly capabilitiesSignal = signal<Capabilities>(
    environment.mode === 'wiki' ? WIKI_CAPABILITIES : OPTIMISTIC_DEFAULT,
  );

  /**
   * Memoized Observable wrapping the bootstrap HTTP call. Subscribers
   * (the constructor + every route guard) share the same response.
   * Errors degrade to OPTIMISTIC_DEFAULT — same posture as before.
   */
  private readonly bootstrap$: Observable<Capabilities>;

  constructor() {
    if (environment.mode === 'wiki') {
      this.bootstrap$ = of(WIKI_CAPABILITIES).pipe(shareReplay(1));
      return;
    }
    this.bootstrap$ = this.http
      .get<Capabilities>('/api/capabilities')
      .pipe(
        catchError(() => of(OPTIMISTIC_DEFAULT)),
        shareReplay(1),
      );
    this.bootstrap$.pipe(take(1)).subscribe({
      next: (caps) => this.capabilitiesSignal.set(caps),
    });
  }

  get capabilities(): Signal<Capabilities> {
    return this.capabilitiesSignal.asReadonly();
  }

  /**
   * Resolve once the bootstrap HTTP call has settled. Route guards use
   * this to defer their decision until the server has reported its
   * actual capability set, so the optimistic default doesn't 404 a
   * route that would otherwise be visible.
   */
  whenReady(): Observable<Capabilities> {
    return this.bootstrap$.pipe(take(1));
  }
}
