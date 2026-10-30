/*
 * grovemd-renderer/doclang — Markdown → DocLang without Angular. Stable.
 */

export { markdownToDocLang } from './md-to-doclang';
export type { Alignment, BlockType, DlDocument, DlNode, FontFamily, FontSize } from './dl-node.model';
export { HAS_SCHEME_RE, isSafeUrl } from './url-safety';
export { resolveRelative } from './resolve-relative';

// For grovemd-renderer's other entry points only; not part of the API.
export { MAX_DEPTH as ɵMAX_DEPTH, simplify as ɵsimplify, toDocLang as ɵtoDocLang } from './md-to-doclang';
