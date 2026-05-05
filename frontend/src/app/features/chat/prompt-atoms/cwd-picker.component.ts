import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  HostListener,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';

/**
 * Cwd picker. Renders a folder icon + basename trigger; opens a
 * popover listing every allowed cwd as a row showing folder icon,
 * basename, and full path. Hovering or focusing the trigger surfaces
 * the full path through a native `title` attribute too. Click-outside
 * and Escape dismiss; matches role-selector styling.
 *
 * Reads from the parent (no store coupling) so the same atom serves
 * both the route shell and the read-only embed mode.
 */
@Component({
  selector: 'grove-chat-cwd-picker',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="trigger"
      [title]="cwd()"
      (click)="toggle()"
      [attr.aria-expanded]="open()"
      [attr.aria-haspopup]="'listbox'"
    >
      <i class="bi bi-folder-fill" aria-hidden="true"></i>
      <span class="basename">{{ basename() }}</span>
      <span class="caret" aria-hidden="true">▾</span>
    </button>

    @if (open()) {
      <div class="popover" role="listbox" aria-label="Pick a working directory">
        @for (c of cwds(); track c) {
          <button
            type="button"
            role="option"
            class="row"
            [class.active]="c === cwd()"
            [attr.aria-selected]="c === cwd()"
            (click)="onPick(c)"
          >
            <i class="bi bi-folder-fill" aria-hidden="true"></i>
            <span class="row-name">{{ basenameOf(c) }}</span>
            <span class="row-full">{{ c }}</span>
          </button>
        }

        @if (cwds().length === 0) {
          <div class="empty">
            No allowed cwds. Run with <code>--chat-root &lt;path&gt;</code>.
          </div>
        }
      </div>
    }
  `,
  styles: [
    `
      :host {
        position: relative;
        display: inline-flex;
      }

      .trigger {
        appearance: none;
        background: var(--color-bg-inset);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        font-size: var(--font-size-sm);
        font-family: var(--font-mono);
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2);
        color: var(--color-text-primary);
      }
      .trigger:hover {
        border-color: var(--color-border-strong);
      }
      .trigger:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .trigger[aria-expanded='true'] {
        border-color: var(--color-border-strong);
      }
      .trigger > i {
        color: var(--color-text-muted);
      }
      .basename {
        max-width: 14ch;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .caret {
        color: var(--color-text-muted);
      }

      .popover {
        position: absolute;
        top: calc(100% + var(--space-2));
        left: 0;
        z-index: 50;
        background: var(--color-bg-elevated);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-lg);
        box-shadow: var(--shadow-lg);
        min-width: 280px;
        max-width: 480px;
        padding: var(--space-2);
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        max-height: 60vh;
        overflow-y: auto;
      }

      .row {
        appearance: none;
        background: transparent;
        border: 0;
        text-align: left;
        padding: var(--space-2) var(--space-3);
        cursor: pointer;
        display: grid;
        grid-template-columns: auto auto 1fr;
        gap: var(--space-2);
        align-items: baseline;
        border-radius: var(--radius-md);
        font-family: var(--font-mono);
        color: var(--color-text-primary);
      }
      .row:hover {
        background: var(--color-bg-hover);
      }
      .row.active {
        background: var(--color-bg-active-item);
      }
      .row:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: -2px;
      }
      .row > i {
        color: var(--color-text-muted);
      }
      .row-name {
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
      }
      .row-full {
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .empty {
        padding: var(--space-3);
        font-size: var(--font-size-sm);
        color: var(--color-text-muted);
      }
      .empty code {
        font-family: var(--font-mono);
        background: var(--color-bg-inset);
        border-radius: var(--radius-sm);
        padding: 0 var(--space-1);
      }
    `,
  ],
})
export class CwdPickerComponent {
  private readonly hostRef = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly cwd = input.required<string>();
  readonly cwds = input.required<readonly string[]>();

  readonly cwdChange = output<string>();

  protected readonly open = signal(false);

  protected readonly basename = computed(() => this.basenameOf(this.cwd()));

  protected basenameOf(path: string): string {
    if (!path) return '(none)';
    const trimmed = path.replace(/\/+$/, '');
    const slash = trimmed.lastIndexOf('/');
    return slash >= 0 ? trimmed.slice(slash + 1) : trimmed;
  }

  protected toggle(): void {
    this.open.update((v) => !v);
  }

  protected close(): void {
    this.open.set(false);
  }

  protected onPick(c: string): void {
    this.cwdChange.emit(c);
    this.close();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.open()) this.close();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: MouseEvent): void {
    if (!this.open()) return;
    const target = event.target as Node | null;
    if (target && !this.hostRef.nativeElement.contains(target)) {
      this.close();
    }
  }
}
