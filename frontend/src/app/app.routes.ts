import { inject } from '@angular/core';
import { CanDeactivateFn, CanMatchFn, Routes } from '@angular/router';
import { map } from 'rxjs/operators';
import type { DocumentShellComponent } from './features/document-shell/document-shell.component';
import { CapabilitiesService } from './core/services/capabilities.service';

/**
 * Functional canDeactivate guard that delegates to the shell so the component owns
 * the prompt-before-discard logic and the active editor reference.
 */
const shellCanDeactivate: CanDeactivateFn<DocumentShellComponent> = (component) =>
  component.canDeactivate();

/**
 * Match `/chat` only when the server has confirmed `--allow-chat`.
 * When chat is off, the route doesn't match — the wildcard fallback
 * handles the URL the same way it would for any other unknown path.
 * The 404 posture is enforced server-side; this guard simply hides
 * the chat surface from the SPA so unsupported builds never try to
 * mount it.
 */
const chatCapability: CanMatchFn = () => {
  const caps = inject(CapabilitiesService);
  return caps.whenReady().pipe(map((c) => c.supports.chat === true));
};

export const routes: Routes = [
  {
    path: 'chat',
    canMatch: [chatCapability],
    loadComponent: () =>
      import('./features/chat/chat-shell.component').then((m) => m.ChatShellComponent),
  },
  {
    path: 'chat/:sessionId',
    canMatch: [chatCapability],
    loadComponent: () =>
      import('./features/chat/chat-shell.component').then((m) => m.ChatShellComponent),
  },
  /* When chat is off the two entries above won't match; these
   * fallbacks render a static 404 instead of falling through to
   * document-shell, which would otherwise probe the documents API
   * for "chat" — a passive-observer fingerprint we want to avoid.
   * Spec §Security line 1844-1851. */
  {
    path: 'chat',
    loadComponent: () =>
      import('./features/chat/chat-not-found.component').then(
        (m) => m.ChatNotFoundComponent,
      ),
  },
  {
    path: 'chat/:sessionId',
    loadComponent: () =>
      import('./features/chat/chat-not-found.component').then(
        (m) => m.ChatNotFoundComponent,
      ),
  },
  {
    path: '**',
    loadComponent: () =>
      import('./features/document-shell/document-shell.component').then((m) => m.DocumentShellComponent),
    canDeactivate: [shellCanDeactivate],
  },
];
