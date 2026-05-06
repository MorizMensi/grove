import { Injectable, signal } from '@angular/core';

export type DrawerView = 'sessions' | 'active';

const PALETTE_KEY = 'grove.chat.paletteCollapsed';
const SESSION_KEY = 'grove.chat.activeSessionId';
const PALETTE_W_KEY = 'grove.chat.paletteWidth';
const DOCK_H_KEY = 'grove.chat.dockHeight';

export const PALETTE_WIDTH_MIN = 200;
export const PALETTE_WIDTH_MAX = 600;
export const PALETTE_WIDTH_DEFAULT = 300;

export const DOCK_HEIGHT_MIN = 220;
export const DOCK_HEIGHT_MAX = 800;
export const DOCK_HEIGHT_DEFAULT = 360;

/**
 * App-scoped state for the chat drawer overlay. Keeps `open`, the
 * active view (sessions list vs. active chat), and the active session
 * id around so closing/reopening the drawer preserves the user's spot.
 *
 * The store is application-scoped (providedIn: 'root') so the
 * underlying ChatService subscriptions in ChatDrawerComponent survive
 * close/reopen — closing the drawer must not abort an in-flight run.
 */
@Injectable({ providedIn: 'root' })
export class ChatDrawerStore {
  readonly open = signal<boolean>(false);
  readonly view = signal<DrawerView>('sessions');
  readonly activeSessionId = signal<string | null>(this.readSession());
  readonly paletteCollapsed = signal<boolean>(this.readPalette());
  readonly paletteWidth = signal<number>(
    this.readNum(PALETTE_W_KEY, PALETTE_WIDTH_DEFAULT, PALETTE_WIDTH_MIN, PALETTE_WIDTH_MAX),
  );
  readonly dockHeight = signal<number>(
    this.readNum(DOCK_H_KEY, DOCK_HEIGHT_DEFAULT, DOCK_HEIGHT_MIN, DOCK_HEIGHT_MAX),
  );

  toggle(): void {
    if (this.open()) this.close();
    else this.openDrawer();
  }

  openDrawer(): void {
    /* If we have a remembered session, jump straight to it; otherwise
     * land on the session list. */
    if (this.activeSessionId()) {
      this.view.set('active');
    } else {
      this.view.set('sessions');
    }
    this.open.set(true);
  }

  close(): void {
    this.open.set(false);
  }

  showSessions(): void {
    this.view.set('sessions');
  }

  selectSession(id: string): void {
    this.activeSessionId.set(id);
    this.writeSession(id);
    this.view.set('active');
  }

  startNewRun(): void {
    armNewRunWatchdog();
    this.activeSessionId.set(null);
    this.writeSession(null);
    this.view.set('active');
  }

  setPaletteWidth(px: number): void {
    const clamped = clamp(px, PALETTE_WIDTH_MIN, PALETTE_WIDTH_MAX);
    this.paletteWidth.set(Math.round(clamped));
    this.writeNum(PALETTE_W_KEY, this.paletteWidth());
  }

  setDockHeight(px: number): void {
    const clamped = clamp(px, DOCK_HEIGHT_MIN, DOCK_HEIGHT_MAX);
    this.dockHeight.set(Math.round(clamped));
    this.writeNum(DOCK_H_KEY, this.dockHeight());
  }

  setPaletteCollapsed(collapsed: boolean): void {
    this.paletteCollapsed.set(collapsed);
    try {
      localStorage.setItem(PALETTE_KEY, collapsed ? '1' : '0');
    } catch {
      /* localStorage may be unavailable (private mode); ignore. */
    }
  }

  private readPalette(): boolean {
    try {
      return localStorage.getItem(PALETTE_KEY) === '1';
    } catch {
      return false;
    }
  }

  private readSession(): string | null {
    try {
      return sessionStorage.getItem(SESSION_KEY);
    } catch {
      return null;
    }
  }

  private writeSession(id: string | null): void {
    try {
      if (id) sessionStorage.setItem(SESSION_KEY, id);
      else sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
  }

  private readNum(key: string, fallback: number, min: number, max: number): number {
    try {
      const raw = localStorage.getItem(key);
      const n = raw ? parseInt(raw, 10) : NaN;
      if (Number.isFinite(n)) return clamp(n, min, max);
    } catch {
      /* ignore */
    }
    return fallback;
  }

  private writeNum(key: string, n: number): void {
    try {
      localStorage.setItem(key, String(n));
    } catch {
      /* ignore */
    }
  }
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

/* ── New-run watchdog ────────────────────────────────────────────────
 * Safety net for the "clicking '+ New run' freezes the tab" bug. We
 * arm a rAF heartbeat the moment the user kicks off a new run; if the
 * main thread misses a frame for >1500ms in the 3-second window after
 * the click we hard-redirect to about:blank rather than let the heap
 * keep growing.
 *
 * window.location.replace runs on the main thread, so it only fires
 * if the loop is busy-but-not-totally-frozen — but in that regime it
 * still beats waiting for the OOM killer. Either way the rate-limiter
 * in DraftsStore.set is the load-bearing safety; this watchdog is
 * belt-and-braces.
 */
const WATCHDOG_TOTAL_MS = 3000;
const WATCHDOG_FRAME_GAP_MS = 1500;
let watchdogActive = false;

function armNewRunWatchdog(): void {
  if (typeof window === 'undefined') return;
  if (watchdogActive) return;
  watchdogActive = true;

  const start =
    typeof performance !== 'undefined' ? performance.now() : Date.now();
  let lastFrame = start;
  let rafHandle = 0;

  const tick = (now: number): void => {
    const gap = now - lastFrame;
    if (gap > WATCHDOG_FRAME_GAP_MS) {
      window.location.replace('about:blank');
      return;
    }
    lastFrame = now;
    if (now - start > WATCHDOG_TOTAL_MS) {
      watchdogActive = false;
      return;
    }
    rafHandle = window.requestAnimationFrame(tick);
  };

  rafHandle = window.requestAnimationFrame(tick);

  /* Belt: even if rAF is throttled (background tab) the timer-based
   * deadline still disarms the watchdog so it doesn't latch. */
  window.setTimeout(() => {
    watchdogActive = false;
    if (rafHandle) window.cancelAnimationFrame(rafHandle);
  }, WATCHDOG_TOTAL_MS + 100);
}
