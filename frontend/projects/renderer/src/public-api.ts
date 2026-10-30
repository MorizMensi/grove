/*
 * grovemd-renderer — the stable API. See docs/renderer.md in Grove's repository.
 * Framework-free conversion: grovemd-renderer/doclang.
 */

export { DocRendererComponent } from './lib/doc-renderer.component';
export {
  ɵdefaultAssetResolver as defaultAssetResolver,
  ɵdefaultLinkResolver as defaultLinkResolver,
  ɵprovideDocRenderContext as provideDocRenderContext,
} from 'grovemd-renderer/editor';
export type {
  DocRenderContext,
  ɵAssetResolver as AssetResolver,
  ɵExternalLink as ExternalLink,
  ɵInternalLink as InternalLink,
  ɵLinkResolver as LinkResolver,
  ɵResolvedLink as ResolvedLink,
} from 'grovemd-renderer/editor';
export { isSafeUrl, resolveRelative } from 'grovemd-renderer/doclang';
