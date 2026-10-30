import { ChangeDetectionStrategy, Component, effect, forwardRef, input, output, signal } from '@angular/core';
import { DlNode } from './dl-node.model';
import { DlNodeComponent } from './dl-node.component';
import { markdownToDocLang } from './md-to-doclang';
import {
  AssetResolver, DOC_RENDER_CONTEXT, DocRenderContext, InternalLink, LinkResolver,
  defaultAssetResolver, defaultLinkResolver,
} from './resolvers';

/**
 * Renders a Markdown document. Where links and images point is the host's
 * call through `linkResolver` and `assetResolver`; internal links are
 * announced through `navigate` and never routed here.
 */
@Component({
  selector: 'grovemd-renderer',
  standalone: true,
  imports: [DlNodeComponent],
  template: `@if (dlNode(); as node) { <dl-node [node]="node"/> }`,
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

  protected readonly dlNode = signal<DlNode | null>(null);
  private generation = 0;

  constructor() {
    effect(() => {
      const md = this.markdown();
      // A conversion that finishes after a newer one started is stale.
      const generation = ++this.generation;
      if (!md) {
        this.dlNode.set(null);
        return;
      }
      markdownToDocLang(md).then(node => {
        if (generation === this.generation) this.dlNode.set(node);
      });
    });
  }
}
