/*
 * grovemd-renderer/editor — for Grove's editor, which renders DocLang it
 * converted itself. Not stable: it changes with Grove.
 */

export { DlNodeComponent } from './dl-node.component';
export { DOC_RENDER_CONTEXT } from './resolvers';
export type { DocRenderContext } from './resolvers';
export type { Alignment, BlockType, DlNode, FontFamily, FontSize } from 'grovemd-renderer/doclang';
export { ɵsimplify as simplify, ɵtoDocLang as toDocLang } from 'grovemd-renderer/doclang';

// For grovemd-renderer's primary entry, which makes them stable API.
export {
  defaultAssetResolver as ɵdefaultAssetResolver,
  defaultLinkResolver as ɵdefaultLinkResolver,
  provideDocRenderContext as ɵprovideDocRenderContext,
} from './resolvers';
export type {
  AssetResolver as ɵAssetResolver,
  ExternalLink as ɵExternalLink,
  InternalLink as ɵInternalLink,
  LinkResolver as ɵLinkResolver,
  ResolvedLink as ɵResolvedLink,
} from './resolvers';
