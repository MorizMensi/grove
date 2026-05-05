/**
 * Re-export of `csrfOrigin` from `edits-middleware.ts`. Chat routes use
 * the same Origin === Host check as the document write surface; the
 * indirection exists so chat-server modules don't reach across into the
 * edits domain for an unrelated import.
 */
export { csrfOrigin } from '../edits-middleware.js';
