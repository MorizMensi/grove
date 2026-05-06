import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

const DEFAULT_TEMPLATE = 'Before starting, read `{path}`.';

/**
 * Context-block atom. A specialised slate-colored block whose body is
 * generated from a path: by default `Before starting, read <path>.`
 *
 * The path is editable in place (so the user can swap a file for a
 * glob without leaving the canvas). The sentence template lives in
 * an inline `<details>` settings strip so a user who wants
 * `Reference \`<path>\` while answering.` can swap it without
 * touching code.
 *
 * Phase 2 ships the visual + path/template editors. The "Browse
 * files" popover stub opens but advertises that a real file picker
 * lands once the backend exposes `/api/documents` for the chat cwd
 * (Phase 4) — keeps the affordance discoverable today without
 * faking results.
 */
@Component({
  selector: 'grove-chat-context-block',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="context" [attr.data-mode]="readonly() ? 'placed-readonly' : 'placed'">
      <button
        type="button"
        class="handle"
        [hidden]="readonly()"
        [attr.aria-label]="'Drag handle for context block'"
      >
        <span aria-hidden="true">⠿</span>
      </button>

      <i class="bi bi-file-earmark-text icon" aria-hidden="true"></i>

      <div class="content">
        <div class="path-row">
          @if (editingPath()) {
            <input
              #pathInput
              type="text"
              class="path-input"
              [ngModel]="path()"
              (ngModelChange)="onPathChange($event)"
              (keydown.enter)="finishPathEdit()"
              (keydown.escape)="cancelPathEdit()"
              (blur)="finishPathEdit()"
              [attr.aria-label]="'Path'"
            />
          } @else {
            <button
              type="button"
              class="path-display"
              [hidden]="readonly()"
              (click)="startPathEdit()"
              [title]="'Edit path'"
            >
              <span class="path">{{ path() || '(no path)' }}</span>
              <i class="bi bi-pencil pencil" aria-hidden="true"></i>
            </button>
            @if (readonly()) {
              <span class="path read">{{ path() }}</span>
            }
          }
          @if (!readonly()) {
            <button
              type="button"
              class="browse"
              (click)="openBrowser($event)"
              title="Browse files in this cwd"
              aria-label="Browse files"
            >
              <i class="bi bi-folder2-open" aria-hidden="true"></i>
            </button>
          }
        </div>
        <p class="body">{{ renderedBody() }}</p>

        @if (!readonly()) {
          <details class="settings">
            <summary>Sentence template…</summary>
            <label>
              <span class="label-text">
                Use <code>{{ '{path}' }}</code> for the path.
              </span>
              <input
                type="text"
                class="template-input"
                [ngModel]="template()"
                (ngModelChange)="onTemplateChange($event)"
              />
            </label>
            <button
              type="button"
              class="reset"
              [disabled]="template() === defaultTemplate"
              (click)="resetTemplate()"
            >
              Reset to default
            </button>
          </details>
        }
      </div>

      @if (!readonly()) {
        <span class="actions" role="group" aria-label="Block actions">
          <button
            type="button"
            class="icon-btn"
            (click)="moveUp.emit()"
            aria-label="Move up"
            title="Move up"
          >↑</button>
          <button
            type="button"
            class="icon-btn"
            (click)="moveDown.emit()"
            aria-label="Move down"
            title="Move down"
          >↓</button>
          <button
            type="button"
            class="icon-btn danger"
            (click)="remove.emit()"
            aria-label="Remove"
            title="Remove"
          >×</button>
        </span>
      }

      @if (browserOpen()) {
        <div class="browser" role="dialog" aria-label="Browse files">
          <p class="browser-help">
            Allowed root: <code>{{ cwd() || '(none)' }}</code>
          </p>
          <p class="browser-stub">
            A real document tree picker lands once chat sessions can
            read the cwd. For now type the relative path above.
          </p>
          <button
            type="button"
            class="browser-close"
            (click)="closeBrowser()"
          >
            Close
          </button>
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .context {
        display: grid;
        grid-template-columns: auto auto 1fr auto;
        gap: var(--space-2);
        align-items: start;
        padding: var(--space-2) var(--space-3);
        background: var(--color-cat-context-bg);
        border: 1px solid var(--color-cat-context-border);
        border-left: 4px solid var(--color-cat-context-text);
        border-radius: var(--radius-md);
        position: relative;
      }
      .handle {
        appearance: none;
        background: transparent;
        border: 0;
        width: 1.5rem;
        height: 1.5rem;
        cursor: grab;
        color: var(--color-text-muted);
        font-size: 1.1em;
        padding: 0;
      }
      .handle:hover {
        color: var(--color-cat-context-text);
      }
      .handle:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .icon {
        color: var(--color-cat-context-text);
        font-size: 1.1em;
        padding-top: 2px;
      }
      .content {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        min-width: 0;
      }
      .path-row {
        display: flex;
        align-items: center;
        gap: var(--space-1);
      }
      .path-input,
      .template-input {
        appearance: none;
        background: var(--color-bg-surface);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-sm);
        padding: var(--space-1) var(--space-2);
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        color: var(--color-text-primary);
        flex: 1;
      }
      .path-input:focus-visible,
      .template-input:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .path-display {
        appearance: none;
        background: transparent;
        border: 0;
        padding: var(--space-1) 0;
        cursor: pointer;
        color: var(--color-cat-context-text);
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
      }
      .path-display:hover .pencil,
      .path-display:focus-visible .pencil {
        opacity: 1;
      }
      .pencil {
        opacity: 0;
        font-size: 0.85em;
        transition: opacity var(--transition-fast);
      }
      .path-display:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
        border-radius: var(--radius-sm);
      }
      .path.read {
        font-family: var(--font-mono);
        font-size: var(--font-size-sm);
        color: var(--color-cat-context-text);
        font-weight: var(--font-weight-medium);
      }
      .browse {
        appearance: none;
        background: transparent;
        border: 0;
        padding: 0 var(--space-1);
        cursor: pointer;
        color: var(--color-text-muted);
      }
      .browse:hover {
        color: var(--color-cat-context-text);
      }
      .browse:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
        border-radius: var(--radius-sm);
      }
      .body {
        margin: 0;
        font-size: var(--font-size-sm);
        color: var(--color-text-primary);
        line-height: 1.5;
      }
      .settings {
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
      }
      .settings summary {
        cursor: pointer;
        list-style-position: outside;
        padding: var(--space-1) 0;
      }
      .settings label {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        margin-top: var(--space-1);
      }
      .label-text {
        color: var(--color-text-muted);
      }
      .label-text code {
        font-family: var(--font-mono);
        background: var(--color-bg-inset);
        padding: 0 var(--space-1);
        border-radius: var(--radius-sm);
      }
      .reset {
        appearance: none;
        background: transparent;
        border: 0;
        margin-top: var(--space-1);
        padding: var(--space-1) 0;
        color: var(--color-text-link);
        font-size: var(--font-size-xs);
        cursor: pointer;
      }
      .reset:disabled {
        opacity: 0.4;
        cursor: not-allowed;
      }
      .actions {
        display: inline-flex;
        gap: var(--space-1);
        align-items: center;
      }
      .icon-btn {
        appearance: none;
        background: transparent;
        border: 0;
        color: var(--color-text-muted);
        width: 1.5rem;
        height: 1.5rem;
        cursor: pointer;
        font-size: 1em;
        border-radius: var(--radius-sm);
      }
      .icon-btn:hover {
        background: var(--color-bg-hover);
        color: var(--color-text-primary);
      }
      .icon-btn.danger:hover {
        color: var(--color-error-icon);
      }
      .icon-btn:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .browser {
        position: absolute;
        top: calc(100% + var(--space-1));
        left: 0;
        right: 0;
        z-index: 30;
        background: var(--color-bg-elevated);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        box-shadow: var(--shadow-md);
        padding: var(--space-3);
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        font-size: var(--font-size-sm);
      }
      .browser-help {
        margin: 0;
        color: var(--color-text-secondary);
      }
      .browser-help code {
        font-family: var(--font-mono);
        background: var(--color-bg-inset);
        padding: 0 var(--space-1);
        border-radius: var(--radius-sm);
      }
      .browser-stub {
        margin: 0;
        color: var(--color-text-muted);
      }
      .browser-close {
        align-self: flex-end;
        appearance: none;
        background: transparent;
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-sm);
        padding: var(--space-1) var(--space-3);
        cursor: pointer;
        color: var(--color-text-secondary);
      }
      .browser-close:hover {
        border-color: var(--color-border-strong);
        color: var(--color-text-primary);
      }
    `,
  ],
})
export class ContextBlockComponent {
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly path = input<string>('');
  /** Optional override of the templated sentence ("Before starting, read `{path}`."). */
  readonly template = input<string>(DEFAULT_TEMPLATE);
  readonly cwd = input<string>('');
  readonly readonly = input<boolean>(false);

  readonly pathChange = output<string>();
  readonly templateChange = output<string>();
  readonly bodyChange = output<string>();
  readonly remove = output<void>();
  readonly moveUp = output<void>();
  readonly moveDown = output<void>();

  protected readonly defaultTemplate = DEFAULT_TEMPLATE;
  protected readonly editingPath = signal(false);
  protected readonly browserOpen = signal(false);

  /* No ngOnInit body-emit: the parent seeds PlacedBlock.body when it
   * adds the context block (`onAddContext`) or when it hydrates from
   * a stored draft, so re-emitting on every mount only thrashes the
   * canvas signal and feeds the autosave/hydrate effect cycle that
   * froze the tab on "+ New run". `onPathChange` / `onTemplateChange`
   * still emit when the user actually edits the path or template. */

  protected renderedBody(): string {
    return this.template().replace('{path}', this.path() || '(no path)');
  }

  protected startPathEdit(): void {
    if (this.readonly()) return;
    this.editingPath.set(true);
  }

  protected finishPathEdit(): void {
    this.editingPath.set(false);
  }

  protected cancelPathEdit(): void {
    this.editingPath.set(false);
  }

  protected onPathChange(next: string): void {
    this.pathChange.emit(next);
    /* Emit a fresh body so the parent's PlacedBlock.body picks up
     * the new sentence without an extra round-trip. */
    this.bodyChange.emit(this.template().replace('{path}', next || '(no path)'));
  }

  protected onTemplateChange(next: string): void {
    this.templateChange.emit(next);
    this.bodyChange.emit(next.replace('{path}', this.path() || '(no path)'));
  }

  protected resetTemplate(): void {
    this.onTemplateChange(DEFAULT_TEMPLATE);
  }

  protected openBrowser(ev: MouseEvent): void {
    ev.stopPropagation();
    this.browserOpen.set(true);
  }

  protected closeBrowser(): void {
    this.browserOpen.set(false);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.browserOpen()) this.closeBrowser();
    if (this.editingPath()) this.cancelPathEdit();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.browserOpen()) return;
    const target = event.target as Node | null;
    if (target && !this.hostRef.nativeElement.contains(target)) {
      this.closeBrowser();
    }
  }
}
