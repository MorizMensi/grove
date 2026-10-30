import { InjectionToken, Provider } from '@angular/core';
import { HAS_SCHEME_RE } from 'grovemd-renderer/doclang';

/**
 * A link the host routes itself: `href` goes on the anchor, `route` comes
 * back in `navigate`. Resolvers never see bare `#fragment` links.
 */
export interface InternalLink {
  readonly kind: 'internal';
  readonly href: string;
  readonly route: string;
}

/** A link the browser opens in a new tab. */
export interface ExternalLink {
  readonly kind: 'external';
  readonly href: string;
}

export type ResolvedLink = InternalLink | ExternalLink;

/**
 * Maps a link as written in the document to where it goes. Receives the
 * trimmed href only after it passed `isSafeUrl`; `null` renders the link's
 * text without an anchor.
 */
export type LinkResolver = (href: string, docPath: string) => ResolvedLink | null;

/**
 * Maps an image source as written in the document to the URL to load.
 * Receives the trimmed src only after it passed `isSafeUrl`; `null` drops
 * the image.
 */
export type AssetResolver = (src: string, docPath: string) => string | null;

/**
 * What every `dl-node` in a tree reads to resolve links and images.
 * `DocRendererComponent` provides itself; a host that mounts `DlNodeComponent`
 * directly provides its own.
 */
export interface DocRenderContext {
  readonly docPath: () => string;
  readonly linkResolver: () => LinkResolver;
  readonly assetResolver: () => AssetResolver;
  readonly navigate: { emit(link: InternalLink): void };
  /** Asked once per Mermaid block, in document order; false leaves it as code. */
  readonly claimDiagram: () => boolean;
}

export const DOC_RENDER_CONTEXT = new InjectionToken<DocRenderContext>('DOC_RENDER_CONTEXT');

/**
 * Without a host resolver only absolute http(s)/mailto links survive. (Bare
 * `#fragment` links never reach a resolver: the renderer keeps them.)
 */
export const defaultLinkResolver: LinkResolver = href =>
  HAS_SCHEME_RE.test(href) ? { kind: 'external', href } : null;

/** Without a host resolver no image loads: where assets live is the host's decision. */
export const defaultAssetResolver: AssetResolver = () => null;

export const DEFAULT_RENDER_CONTEXT: DocRenderContext = {
  docPath: () => '',
  linkResolver: () => defaultLinkResolver,
  assetResolver: () => defaultAssetResolver,
  navigate: { emit: () => undefined },
  claimDiagram: () => true,
};

/**
 * Provides DOC_RENDER_CONTEXT for hosts that mount DlNodeComponent
 * themselves. Members left out or given as `undefined` get the defaults, so
 * a member added later never breaks a host. A factory runs in an injection
 * context.
 */
export function provideDocRenderContext(
  context: Partial<DocRenderContext> | (() => Partial<DocRenderContext>),
): Provider {
  return {
    provide: DOC_RENDER_CONTEXT,
    useFactory: (): DocRenderContext => ({
      ...DEFAULT_RENDER_CONTEXT,
      ...definedMembers(typeof context === 'function' ? context() : context),
    }),
  };
}

function definedMembers<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, member]) => member !== undefined)) as Partial<T>;
}
