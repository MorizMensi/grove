import { Injector, Provider, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { LocationStrategy } from '@angular/common';
import { ActivatedRoute, Params, Router } from '@angular/router';
import { CONTENT_URL_PREFIX } from '@shared/content-url';
import {
  AssetResolver, DocRenderContext, InternalLink, LinkResolver, provideDocRenderContext, resolveRelative,
} from 'grovemd-renderer';
import { HAS_SCHEME_RE } from 'grovemd-renderer/doclang';

/**
 * Grove's answers to the renderer's questions: the document is the routed
 * path, documents are routes without their `.md`, other files carry their
 * extension as a query parameter, and assets are served from `/_content/`.
 * Router and LocationStrategy are looked up on first use, as RouterLink was:
 * a host whose documents contain no internal links never needs them.
 */
/** The members Grove supplies; the renderer's defaults fill in the rest. */
export type GroveRenderContext = Pick<DocRenderContext, 'docPath' | 'linkResolver' | 'assetResolver' | 'navigate'>;

export function groveRenderContext(): GroveRenderContext {
  const route = inject(ActivatedRoute);
  const injector = inject(Injector);
  const linkResolver = groveLinkResolver(route, injector);
  // A signal of the route, so the same markdown on a new route still re-resolves.
  const docPath = toSignal(route.url.pipe(map(joinSegments)), { initialValue: joinSegments(route.snapshot.url) });
  return {
    docPath,
    linkResolver: () => linkResolver,
    assetResolver: () => groveAssetResolver,
    navigate: { emit: (link: InternalLink) => void injector.get(Router).navigateByUrl(link.route) },
  };
}

/** For hosts that mount `DlNodeComponent` themselves, like the editor's block widgets. */
export function provideGroveRenderContext(): Provider {
  return provideDocRenderContext(groveRenderContext);
}

function groveLinkResolver(route: ActivatedRoute, injector: Injector): LinkResolver {
  return (href, docPath) => {
    if (HAS_SCHEME_RE.test(href)) return { kind: 'external', href };
    const router = injector.get(Router);
    const tree = router.createUrlTree(linkCommands(href, docPath), {
      relativeTo: route,
      fragment: fragmentOf(href),
      queryParams: extensionParam(href),
    });
    const url = router.serializeUrl(tree);
    return { kind: 'internal', href: injector.get(LocationStrategy).prepareExternalUrl(url), route: url };
  };
}

/** `/x` is a path on this origin; `//x` and `/\\x` are other hosts and never count as one. */
const ROOT_PATH_RE = /^\/(?![\\/])/;

const groveAssetResolver: AssetResolver = (src, docPath) => {
  if (HAS_SCHEME_RE.test(src) || ROOT_PATH_RE.test(src)) return src;
  const resolved = resolveRelative(dirSegments(docPath), src);
  return resolved ? `/${CONTENT_URL_PREFIX}/${resolved}` : null;
};

function joinSegments(segments: readonly { path: string }[]): string {
  return segments.map(s => s.path).join('/');
}

function linkCommands(href: string, docPath: string): string[] {
  if (href.startsWith('#')) return [];
  const resolved = resolveRelative(dirSegments(docPath), pathOf(href)) ?? '';
  const dotIdx = resolved.lastIndexOf('.');
  const slashIdx = resolved.lastIndexOf('/');
  const finalPath = dotIdx > slashIdx ? resolved.slice(0, dotIdx) : resolved;
  return finalPath ? ['/' + finalPath] : ['/'];
}

function extensionParam(href: string): Params | null {
  if (href.startsWith('#')) return null;
  const rawPath = pathOf(href);
  const dotIdx = rawPath.lastIndexOf('.');
  const slashIdx = rawPath.lastIndexOf('/');
  if (dotIdx > slashIdx) {
    const ext = rawPath.slice(dotIdx + 1).toLowerCase();
    if (ext !== 'md') return { extension: ext };
  }
  return null;
}

function fragmentOf(href: string): string | undefined {
  const i = href.indexOf('#');
  return i >= 0 ? href.slice(i + 1) || undefined : undefined;
}

function pathOf(href: string): string {
  const i = href.indexOf('#');
  return i >= 0 ? href.slice(0, i) : href;
}

function dirSegments(docPath: string): string[] {
  return docPath.split('/').filter(Boolean).slice(0, -1);
}
