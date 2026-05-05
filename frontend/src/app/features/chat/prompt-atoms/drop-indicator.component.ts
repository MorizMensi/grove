import {
  ChangeDetectionStrategy,
  Component,
  input,
} from '@angular/core';

@Component({
  selector: 'grove-chat-drop-indicator',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="line"
      role="separator"
      aria-label="drop here"
      [class.active]="active()"
      [class.dashed]="dashed()"
    ></div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .line {
        height: 2px;
        margin: var(--space-1) 0;
        background: transparent;
        border-top: 2px solid transparent;
        transition: border-color var(--transition-fast),
          background var(--transition-fast);
      }
      .line.active {
        background: var(--color-border-focus);
        border-top-color: var(--color-border-focus);
        box-shadow: 0 0 0 2px
          color-mix(in srgb, var(--color-border-focus) 15%, transparent);
      }
      .line.dashed.active {
        background: transparent;
        border-top: 2px dashed var(--color-border-focus);
      }
      @media (prefers-reduced-motion: reduce) {
        .line {
          transition: none;
        }
      }
    `,
  ],
})
export class DropIndicatorComponent {
  readonly active = input<boolean>(false);
  readonly dashed = input<boolean>(false);
}
