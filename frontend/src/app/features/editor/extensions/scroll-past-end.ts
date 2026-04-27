import { EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import type { Extension } from '@codemirror/state';

/**
 * Adds dynamic `padding-bottom` to `.cm-content` so the last line of the
 * document can be scrolled to the top of the viewport — the "scroll past end"
 * pattern from Sublime / VS Code / Obsidian.
 *
 * The padding equals the scroller's client height minus one default line
 * height, recomputed via `ResizeObserver` on layout shifts (window resize,
 * sidebar/zen toggles) and on `ViewUpdate.geometryChanged`. The CSS-only
 * alternative (`100vh`) is wrong here because `.cm-host` height is determined
 * by surrounding layout, not the viewport.
 */
class ScrollPastEndPlugin {
  private readonly resizeObserver: ResizeObserver;

  constructor(private readonly view: EditorView) {
    this.resizeObserver = new ResizeObserver(() => this.applyPadding());
    this.resizeObserver.observe(view.scrollDOM);
    queueMicrotask(() => this.applyPadding());
  }

  update(update: ViewUpdate): void {
    if (update.geometryChanged) {
      this.applyPadding();
    }
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    this.view.contentDOM.style.paddingBottom = '';
  }

  private applyPadding(): void {
    const scrollerHeight = this.view.scrollDOM.clientHeight;
    if (scrollerHeight === 0) { return; }
    const lineHeight = this.view.defaultLineHeight;
    const padding = Math.max(0, scrollerHeight - lineHeight);
    this.view.contentDOM.style.paddingBottom = `${padding}px`;
  }
}

export function scrollPastEnd(): Extension {
  return ViewPlugin.fromClass(ScrollPastEndPlugin);
}
