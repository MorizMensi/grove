import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { ModalComponent } from '../modal/modal.component';

export interface DialogAction {
  id: string;
  label: string;
  primary?: boolean;
}

let uid = 0;

@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <grove-modal
      [labelledBy]="titleId"
      [describedBy]="bodyId"
      (closed)="emit('cancel')"
    >
      <h2 [id]="titleId" class="title">{{ title() }}</h2>
      <p [id]="bodyId" class="body">{{ body() }}</p>
      <div class="actions">
        @for (action of actions(); track action.id) {
          <button
            type="button"
            class="action"
            [class.primary]="action.primary"
            (click)="emit(action.id)"
          >{{ action.label }}</button>
        }
      </div>
    </grove-modal>
  `,
  styles: [
    `
      :host {
        --modal-width: min(32rem, calc(100vw - 2rem));
      }
      .title {
        margin: var(--space-5) var(--space-6) 0;
        font-size: var(--font-size-base);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-heading);
      }
      .body {
        margin: var(--space-3) var(--space-6) 0;
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
      }
      .actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2);
        padding: var(--space-4) var(--space-6);
      }
      .action {
        padding: var(--space-2) var(--space-4);
        border-radius: var(--radius-md);
        border: 1px solid var(--color-border-default);
        background: transparent;
        color: var(--color-text-primary);
        font-size: var(--font-size-sm);
        cursor: pointer;
        transition: background var(--duration-fast) var(--easing-default),
                    color var(--duration-fast) var(--easing-default),
                    border-color var(--duration-fast) var(--easing-default);
      }
      .action:hover {
        background: var(--color-bg-hover);
      }
      .action.primary {
        background: var(--color-bg-active-item);
        color: var(--color-text-link);
        border-color: var(--color-bg-active-item);
      }
      .action.primary:hover {
        background: var(--color-bg-active-item);
        color: var(--color-text-link);
      }
      .action:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
    `,
  ],
})
export class ConfirmDialogComponent implements AfterViewInit, OnDestroy {
  readonly title = input.required<string>();
  readonly body = input.required<string>();
  readonly actions = input.required<DialogAction[]>();
  readonly choice = output<string>();

  readonly titleId = `dlg-title-${++uid}`;
  readonly bodyId = `dlg-body-${uid}`;

  private readonly elementRef = inject(ElementRef);
  private readonly primary = computed(() => this.actions().find((a) => a.primary));

  private resolved = false;

  ngAfterViewInit(): void {
    // Modal auto-focuses the first focusable; override to prefer the
    // primary action if it isn't the first button.
    queueMicrotask(() => this.focusPrimaryOrFirst());
  }

  ngOnDestroy(): void {
    // Mark resolved so stray events don't emit after teardown.
    this.resolved = true;
  }

  emit(id: string): void {
    if (this.resolved) { return; }
    this.resolved = true;
    this.choice.emit(id);
  }

  // Esc + backdrop close + Tab focus trap are owned by <grove-modal>.
  // Only Enter-on-primary lives here because it needs domain awareness
  // of which action is the default.
  @HostListener('document:keydown.enter', ['$event'])
  onEnter(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const host = this.elementRef.nativeElement as HTMLElement;
    // If a button has focus, let its click fire naturally.
    if (target && target.tagName === 'BUTTON' && host.contains(target)) {
      return;
    }
    const primary = this.primary();
    if (!primary) { return; }
    event.preventDefault();
    this.emit(primary.id);
  }

  private focusPrimaryOrFirst(): void {
    const focusables = this.focusables();
    if (focusables.length === 0) { return; }
    const primary = this.primary();
    const preferred = primary
      ? focusables.find((el) => el.textContent?.trim() === primary.label)
      : undefined;
    (preferred ?? focusables[0]).focus();
  }

  private focusables(): HTMLElement[] {
    const host = this.elementRef.nativeElement as HTMLElement;
    return Array.from(
      host.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      ),
    );
  }
}
