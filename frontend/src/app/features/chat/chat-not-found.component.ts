import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { GroveMarkComponent } from '../../shared/grove-mark/grove-mark.component';
import { ThemeSwitcherComponent } from '../../shared/theme-switcher/theme-switcher.component';

/**
 * Shown when the SPA hits a `/chat` URL but the server is running
 * without `--allow-chat`. Spec §Security line 1844-1851: "the user
 * gets a 404 from the SPA shell, not a redirect-with-warning…
 * Returning 404 instead of 403 means a passive attacker cannot
 * fingerprint Grove instances that are not running with chat
 * enabled."
 *
 * Crucially, this component does *not* probe the documents API for
 * the requested path. Falling through to document-shell would
 * trigger a `GET /api/documents?path=chat` whose 404 is
 * indistinguishable from "no such doc" — but the request itself is
 * a network-observable signal that the SPA tried to load chat as a
 * documents path. Rendering a static 404 here closes that leak.
 */
@Component({
  selector: 'grove-chat-not-found',
  standalone: true,
  imports: [RouterLink, GroveMarkComponent, ThemeSwitcherComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="shell">
      <header class="topbar">
        <a class="brand" [routerLink]="['/']" aria-label="Back to wiki">
          <grove-mark width="20" height="20"></grove-mark>
          <span class="brand-name">Grove</span>
        </a>
        <div class="topbar-actions">
          <app-theme-switcher></app-theme-switcher>
        </div>
      </header>
      <main class="body">
        <p class="empty-state">Document not found.</p>
      </main>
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
      }
      .topbar-actions {
        margin-left: auto;
      }
      .body {
        flex: 1;
        padding: var(--space-6);
      }
      .empty-state {
        margin: 0;
        color: var(--color-text-secondary);
      }
    `,
  ],
})
export class ChatNotFoundComponent {}
