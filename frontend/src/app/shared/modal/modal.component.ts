import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  input,
  output,
} from '@angular/core';

/**
 * Reusable centered (or top-aligned) modal: dim+blurred backdrop, focus
 * trap, Esc/backdrop close, focus restore. Hosts project their card
 * content via <ng-content>; the modal stays visually neutral aside
 * from the surrounding chrome so each host can size its own body via
 * the `--modal-width` / `--modal-max-height` custom properties.
 *
 * Stack semantics: when multiple modals are open at the same time
 * (e.g. the shortcut-capture popup opened from inside the help
 * overlay), only the topmost reacts to Escape and to Tab cycling. The
 * static `stack` tracks live instances; each registers in `ngOnInit`
 * and unregisters in `ngOnDestroy`.
 */
@Component({
  selector: 'grove-modal',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './modal.component.html',
  styleUrl: './modal.component.scss',
})
export class ModalComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly labelledBy = input<string | null>(null);
  readonly label = input<string | null>(null);
  readonly describedBy = input<string | null>(null);
  readonly verticalAlign = input<'center' | 'top'>('center');
  readonly closed = output<void>();

  @ViewChild('dialog', { static: true }) dialogRef!: ElementRef<HTMLElement>;

  private static stack: ModalComponent[] = [];
  private previouslyFocused: HTMLElement | null = null;

  ngOnInit(): void {
    this.previouslyFocused = (document.activeElement as HTMLElement | null) ?? null;
    ModalComponent.stack.push(this);
  }

  ngAfterViewInit(): void {
    queueMicrotask(() => this.focusFirst());
  }

  ngOnDestroy(): void {
    const idx = ModalComponent.stack.indexOf(this);
    if (idx >= 0) {
      ModalComponent.stack.splice(idx, 1);
    }
    const prev = this.previouslyFocused;
    if (prev && document.body.contains(prev)) {
      prev.focus();
    }
  }

  onBackdropClick(event: MouseEvent): void {
    // Backdrop owns the click only when the click landed on the
    // backdrop itself — not when a click bubbled up from the
    // projected dialog content.
    if (event.target === event.currentTarget) {
      this.closed.emit();
    }
  }

  @HostListener('document:keydown.escape', ['$event'])
  onEsc(event: KeyboardEvent): void {
    if (!this.isTopmost()) { return; }
    event.preventDefault();
    event.stopPropagation();
    this.closed.emit();
  }

  // Two listeners because Angular's `keydown.tab` host binding does
  // not match when Shift is also held — it requires `keydown.shift.tab`
  // as a separate filter. Both delegate to the same trap logic.
  @HostListener('document:keydown.tab', ['$event'])
  onTabForward(event: KeyboardEvent): void {
    this.onTab(event);
  }

  @HostListener('document:keydown.shift.tab', ['$event'])
  onTabBackward(event: KeyboardEvent): void {
    this.onTab(event);
  }

  private onTab(event: KeyboardEvent): void {
    if (!this.isTopmost()) { return; }
    const focusables = this.focusables();
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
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

  private isTopmost(): boolean {
    return ModalComponent.stack.at(-1) === this;
  }

  private focusFirst(): void {
    const focusables = this.focusables();
    if (focusables.length > 0) {
      focusables[0].focus();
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
