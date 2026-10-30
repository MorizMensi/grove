/*
 * grovemd-renderer — public API. See docs/renderer.md in Grove's repository.
 */

// The component most hosts need.
export { DocRendererComponent } from './lib/doc-renderer.component';

// The host's side of the contract.
export {
  DOC_RENDER_CONTEXT,
  defaultAssetResolver,
  defaultLinkResolver,
} from './lib/resolvers';
export type {
  AssetResolver,
  DocRenderContext,
  ExternalLink,
  InternalLink,
  LinkResolver,
  ResolvedLink,
} from './lib/resolvers';
export { HAS_SCHEME_RE, isSafeUrl, resolveRelative, markdownToDocLang } from 'grovemd-renderer/doclang';
export { ɵsimplify as simplify, ɵtoDocLang as toDocLang } from 'grovemd-renderer/doclang';
export type { Alignment, BlockType, DlNode, FontFamily, FontSize } from 'grovemd-renderer/doclang';
export type { DlExtendedValue, DlNodeExtended } from './lib/dl-normalize';

// For hosts that render DocLang they converted themselves.
export { DlNodeComponent } from './lib/dl-node.component';
