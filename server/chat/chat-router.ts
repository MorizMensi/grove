/**
 * Express router for the `/api/chat/*` surface. Mounted by
 * `server/index.ts` only when `--allow-chat` is set; the require-chat
 * gate inside still returns **404** (not 403) when the flag is absent,
 * so a passive attacker cannot fingerprint a chat-disabled instance by
 * the response code. The same posture is applied to the SPA route
 * guard so `/chat` and `/api/chat/*` look identical to "not built".
 *
 * Gate stack mirrors `documents.ts`:
 *   requireChat(allowChat) → csrfOrigin → route-local body parser
 *   → jsonErrorHandler → handler.
 *
 * v1 (Phase 4) returns shape-correct mock responses. Phase 5 swaps the
 * handlers for real `claude` spawn + JSONL replay; the route shapes do
 * not change.
 */
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';

import { csrfOrigin } from './chat-csrf.js';
import type { CwdAllowlist } from './cwd-allowlist.js';

export interface ChatRouterOptions {
  allowChat: boolean;
  /** Required when allowChat is true. Used by future routes to gate cwd. */
  cwdAllowlist?: CwdAllowlist;
  /** Default cwd to surface in `GET /api/chat/cwds?default=...`. */
  defaultCwd?: string;
}

/**
 * Reject chat requests with **404** when `--allow-chat` is absent. 404
 * (not 403) so the response is indistinguishable from "no such route",
 * matching the SPA's own 404 for `/chat` when the capability is off.
 */
export function requireChat(allowChat: boolean) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    if (!allowChat) {
      res.status(404).json({ error: 'not-found' });
      return;
    }
    next();
  };
}

export function chatRouter(options: ChatRouterOptions): Router {
  const router = Router();
  const allowChat = options.allowChat === true;

  /* Apply the require-chat gate to every chat route. Mounted first so
   * even unknown sub-paths under `/api/chat/*` 404 when chat is off. */
  router.use(requireChat(allowChat));

  /* Origin === Host on every state-changing route. We apply it at the
   * router level for read routes too — there is no "safe" GET on the
   * chat surface; sessions, streams and logs all expose project file
   * content the requester just asked claude to read. */
  router.use(csrfOrigin);

  return router;
}
