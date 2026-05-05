import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
} from '@angular/core';

@Component({
  selector: 'grove-chat-cost-line',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="line">{{ text() }}</span>`,
  styles: [
    `
      :host {
        display: inline-block;
      }
      .line {
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-muted);
        white-space: nowrap;
      }
    `,
  ],
})
export class CostLineComponent {
  readonly costUsd = input<number | null | undefined>(null);
  readonly tokensIn = input<number | null | undefined>(null);
  readonly tokensOut = input<number | null | undefined>(null);
  readonly cacheTokens = input<number | null | undefined>(null);

  protected readonly text = computed(() => {
    const parts: string[] = [];
    const cost = this.costUsd();
    if (cost !== null && cost !== undefined) {
      parts.push(`$${cost.toFixed(4)}`);
    }
    const ti = this.tokensIn();
    const to = this.tokensOut();
    if (ti !== null && ti !== undefined && to !== null && to !== undefined) {
      parts.push(`${formatTokens(ti)} in / ${formatTokens(to)} out`);
    }
    const cache = this.cacheTokens();
    if (cache !== null && cache !== undefined && cache > 0) {
      parts.push(`cache ${formatTokens(cache)}`);
    }
    return parts.join(' · ');
  });
}

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return `${n}`;
}
