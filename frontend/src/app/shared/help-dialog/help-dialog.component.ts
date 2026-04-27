import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  ViewChild,
  input,
  output,
} from '@angular/core';
import { MdNodeComponent } from '../doclang/md-node.component';

let uid = 0;

/**
 * Modal that lists keyboard shortcuts. Markdown is rendered through the
 * `md-node` doclang pipeline so the overlay inherits the wiki's theming
 * for tables, headings, and inline code.
 *
 * Mirrors `ConfirmDialogComponent`'s structural conventions: backdrop +
 * dialog card, ARIA `role="dialog"` + `aria-modal="true"`, escape-to-close,
 * and a tab focus trap. This is a passive viewer, not a confirmation, so
 * it lives outside `DialogService` and is mounted inline by
 * `DocumentShellComponent`.
 */
@Component({
  selector: 'grove-help-dialog',
  standalone: true,
  imports: [MdNodeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="backdrop" (click)="onBackdrop()">
      <div
        #dialog
        class="dialog"
        role="dialog"
        aria-modal="true"
        [attr.aria-labelledby]="titleId"
        (click)="$event.stopPropagation()"
      >
        <header class="header">
          <h2 [id]="titleId" class="title">Keyboard shortcuts</h2>
          <button
            #closeButton
            type="button"
            class="close"
            aria-label="Close"
            (click)="onClose()"
          >&times;</button>
        </header>
        <div class="body">
          <md-node [markdown]="markdown()"></md-node>
        </div>
      </div>
    </div>
  `,
  styleUrl: './help-dialog.component.scss',
})
export class HelpDialogComponent implements AfterViewInit {
  readonly markdown = input.required<string>();
  readonly closed = output<void>();

  readonly titleId = `help-title-${++uid}`;

  @ViewChild('dialog', { static: true }) dialogRef!: ElementRef<HTMLElement>;
  @ViewChild('closeButton', { static: true }) closeRef!: ElementRef<HTMLButtonElement>;

  ngAfterViewInit(): void {
    queueMicrotask(() => this.closeRef.nativeElement.focus());
  }

  onBackdrop(): void {
    this.closed.emit();
  }

  onClose(): void {
    this.closed.emit();
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEsc(event: KeyboardEvent): void {
    event.preventDefault();
    this.closed.emit();
  }

  @HostListener('document:keydown.tab', ['$event'])
  onTab(event: KeyboardEvent): void {
    const focusables = this.focusables();
    if (focusables.length === 0) { return; }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    if (event.shiftKey && active === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    } else if (active && !this.dialogRef.nativeElement.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(
      this.dialogRef.nativeElement.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    );
  }
}
