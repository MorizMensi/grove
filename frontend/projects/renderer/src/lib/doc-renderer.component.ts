import {
  ChangeDetectionStrategy, Component, ErrorHandler, InjectionToken, effect, forwardRef, inject, input, output, signal,
  untracked,
} from '@angular/core';
import { DlDocument, DlNode } from 'grovemd-renderer/doclang';
import { markdownToDocLang } from 'grovemd-renderer/doclang';
import {
  DOC_RENDER_CONTEXT, DlNodeComponent, DocRenderContext, ɵAssetResolver as AssetResolver,
  ɵInternalLink as InternalLink, ɵLinkResolver as LinkResolver,
  ɵdefaultAssetResolver as defaultAssetResolver, ɵdefaultLinkResolver as defaultLinkResolver,
} from 'grovemd-renderer/editor';

/** More diagrams than this in one document stay as code: each one blocks the page while Mermaid lays it out. */
const MAX_DIAGRAMS = 20;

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
    @if (shown(); as shown) {
      <dl-node [node]="shown.node"/>
    } @else if (failed()) {
      <p class="grovemd-error" role="alert">This document could not be rendered.</p>
    }`,
  // contain: paint keeps anything a document positions oddly from painting over the host's page.
  styles: [':host { display: block; contain: paint; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{
    provide: DOC_RENDER_CONTEXT,
    useFactory: () => inject(forwardRef(() => DocRendererComponent)).renderContext,
  }],
})
export class DocRendererComponent {
  readonly markdown = input<string | null>(null);
  /** The document's own path, handed to the resolvers as their base. */
  readonly docPath = input<string>('');
  readonly linkResolver = input<LinkResolver>(defaultLinkResolver);
  readonly assetResolver = input<AssetResolver>(defaultAssetResolver);
  readonly navigate = output<InternalLink>();
  /** The conversion failed; the view shows an error state instead of the document. */
  readonly error = output<unknown>();

  /** The document on screen and the docPath it was converted for: its links never follow a newer one early. */
  protected readonly shown = signal<{ node: DlNode; docPath: string } | null>(null);
  protected readonly failed = signal(false);

  /** What the dl-node tree reads; DocRenderContext's own shape, so new members get defaults elsewhere. */
  readonly renderContext: DocRenderContext = {
    docPath: () => this.shown()?.docPath ?? untracked(this.docPath),
    linkResolver: () => this.linkResolver(),
    assetResolver: () => this.assetResolver(),
    navigate: this.navigate,
    claimDiagram: () => this.diagrams++ < MAX_DIAGRAMS,
  };
  private diagrams = 0;
  private readonly convert = inject(DOC_CONVERTER);
  private readonly errorHandler = inject(ErrorHandler);
  private generation = 0;

  constructor() {
    effect(() => {
      const md = this.markdown();
      // A new docPath converts again, so the node and its docPath change together.
      const docPath = this.docPath();
      // A conversion that finishes after a newer one started is stale.
      const generation = ++this.generation;
      if (!md) {
        this.shown.set(null);
        this.failed.set(false);
        return;
      }
      this.convert(md).then(
        doc => {
          if (generation !== this.generation) return;
          this.diagrams = 0;
          this.shown.set({ node: rootNode(doc), docPath });
          this.failed.set(false);
        },
        (err: unknown) => {
          if (generation !== this.generation) return;
          this.shown.set(null);
          this.failed.set(true);
          this.error.emit(err);
          this.errorHandler.handleError(err);
        },
      );
    });
  }
}
