import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { DocRendererComponent } from './doc-renderer.component';
import { groveRenderContext } from './grove-render-context';

/** Grove's Markdown view: the renderer, with Grove's routes and `/_content/` URLs. */
@Component({
  selector: 'md-node',
  standalone: true,
  imports: [DocRendererComponent],
  templateUrl: './md-node.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MdNodeComponent {
  @Input() markdown!: string;

  protected readonly grove = groveRenderContext();
}
