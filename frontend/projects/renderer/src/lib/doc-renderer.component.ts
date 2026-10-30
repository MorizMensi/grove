import {
  ChangeDetectionStrategy, Component, ErrorHandler, InjectionToken, effect, forwardRef, inject, input, output, signal,
} from '@angular/core';
import { DlDocument, DlNode } from 'grovemd-renderer/doclang';
import { markdownToDocLang } from 'grovemd-renderer/doclang';
import {
  DOC_RENDER_CONTEXT, DlNodeComponent, DocRenderContext, ɵAssetResolver as AssetResolver,
  ɵInternalLink as InternalLink, ɵLinkResolver as LinkResolver,
  ɵdefaultAssetResolver as defaultAssetResolver, ɵdefaultLinkResolver as defaultLinkResolver,
} from 'grovemd-renderer/editor';

/** A one-block document renders as that block, with no wrapper: the DOM Grove has always produced. */
function rootNode(doc: DlDocument): DlNode {
  return doc.children.length === 1 ? doc.children[0] : doc;
}

/** The Markdown → DocLang step, a token only so specs can make it fail. Not public. */
export const DOC_CONVERTER = new InjectionToken<(markdown: string) => Promise<DlDocument>>('DOC_CONVERTER', {
  providedIn: 'root',
  factory: () => markdownToDocLang,
});

/**
 * Renders a Markdown document. Where links and images point is the host's
 * call through `linkResolver` and `assetResolver`; internal links are
 * announced through `navigate` and never routed here.
 */
@Component({
  selector: 'grovemd-renderer',
  standalone: true,
  imports: [DlNodeComponent],
  template: `
    @if (dlNode(); as node) {
      <dl-node [node]="node"/>
    } @else if (failed()) {
      <p class="grovemd-error" role="alert">This document could not be rendered.</p>
    }`,
  // contain: paint keeps anything a document positions oddly from painting over the host's page.
  styles: [':host { display: block; contain: paint; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: DOC_RENDER_CONTEXT, useExisting: forwardRef(() => DocRendererComponent) }],
})
export class DocRendererComponent implements DocRenderContext {
  readonly markdown = input<string | null>(null);
  /** The document's own path, handed to the resolvers as their base. */
  readonly docPath = input<string>('');
  readonly linkResolver = input<LinkResolver>(defaultLinkResolver);
  readonly assetResolver = input<AssetResolver>(defaultAssetResolver);
  readonly navigate = output<InternalLink>();
  /** The conversion failed; the view shows an error state instead of the document. */
  readonly error = output<unknown>();

  protected readonly dlNode = signal<DlNode | null>(null);
  protected readonly failed = signal(false);
  private readonly convert = inject(DOC_CONVERTER);
  private readonly errorHandler = inject(ErrorHandler);
  private generation = 0;

  constructor() {
    effect(() => {
      const md = this.markdown();
      // A conversion that finishes after a newer one started is stale.
      const generation = ++this.generation;
      if (!md) {
        this.dlNode.set(null);
        this.failed.set(false);
        return;
      }
      this.convert(md).then(
        doc => {
          if (generation !== this.generation) return;
          this.dlNode.set(rootNode(doc));
          this.failed.set(false);
        },
        (err: unknown) => {
          if (generation !== this.generation) return;
          this.dlNode.set(null);
          this.failed.set(true);
          this.error.emit(err);
          this.errorHandler.handleError(err);
        },
      );
    });
  }
}
