import { Injectable, signal } from '@angular/core';

export type DrawerView = 'sessions' | 'active';

const PALETTE_KEY = 'grove.chat.paletteCollapsed';
const SESSION_KEY = 'grove.chat.activeSessionId';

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
    this.activeSessionId.set(null);
    this.writeSession(null);
    this.view.set('active');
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
}
