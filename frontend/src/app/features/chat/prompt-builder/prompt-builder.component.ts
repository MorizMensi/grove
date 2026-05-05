import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  OnInit,
  output,
  signal,
} from '@angular/core';

import { PresetPaletteComponent } from './preset-palette.component';
import { PromptCanvasComponent } from './prompt-canvas.component';
import { RoleBarComponent } from '../prompt-atoms/role-bar.component';
import { RunButtonComponent } from '../prompt-atoms/run-button.component';
import { PromptPreviewComponent } from '../prompt-atoms/prompt-preview.component';
import type {
  BlockSource,
  PermissionMode,
  PlacedBlock,
  Role,
} from '@shared/types/chat';

let counter = 1000;

/**
 * The prompt-builder shell. Composes role bar + palette + canvas +
 * preview + run button. Owns canonical canvas state for the demo
 * (signal-backed, immutable updates only).
 */
@Component({
  selector: 'grove-chat-prompt-builder',
  standalone: true,
  imports: [
    RoleBarComponent,
    PresetPaletteComponent,
    PromptCanvasComponent,
    PromptPreviewComponent,
    RunButtonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="builder">
      <grove-chat-role-bar
        [roles]="roles()"
        [activeRoleId]="activeRoleId()"
        [mode]="mode()"
        [modeOverridden]="modeOverridden()"
        [cwd]="cwd()"
        [cwds]="cwds()"
        [tools]="tools()"
        [toolsOverridden]="toolsOverridden()"
        (roleChange)="onRoleChange($event)"
        (modeChange)="onModeChange($event)"
        (cwdChange)="cwdChange.emit($event)"
        (toolsChange)="onToolsChange($event)"
      ></grove-chat-role-bar>

      <section class="section">
        <h2 class="section-title">Preset palette</h2>
        <grove-chat-preset-palette
          [blocks]="paletteBlocks()"
          (dragStart)="onDragSource($event)"
          (addContext)="onAddContext()"
        ></grove-chat-preset-palette>
      </section>

      <section class="section">
        <div class="canvas-header">
          <h2 class="section-title">Prompt canvas</h2>
          <span class="count">{{ canvas().length }} block{{ canvas().length === 1 ? '' : 's' }}</span>
        </div>
        <grove-chat-prompt-canvas
          [canvas]="canvas()"
          (bodyChange)="onBodyChange($event)"
          (remove)="onRemove($event)"
          (moveUp)="onMoveUp($event)"
          (moveDown)="onMoveDown($event)"
          (dropFromPalette)="onDropFromPalette($event)"
        ></grove-chat-prompt-canvas>
      </section>

      <grove-chat-prompt-preview
        [role]="activeRole()"
        [canvas]="canvas()"
        [initiallyOpen]="false"
      ></grove-chat-prompt-preview>

      <footer class="footer">
        <span class="summary">
          {{ activeRole()?.label }} · {{ mode() }} · {{ cwd() }}
        </span>
        <grove-chat-run-button
          label="Run"
          [disabled]="canvas().length === 0"
          [disabledReason]="canvas().length === 0 ? 'Empty prompt' : null"
          (run)="run.emit({ role: activeRole(), canvas: canvas(), mode: mode(), cwd: cwd() })"
        ></grove-chat-run-button>
      </footer>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
      }
      .builder {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      .section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }
      .section-title {
        margin: 0;
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-semibold);
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--color-text-muted);
      }
      .canvas-header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
      }
      .count {
        font-size: var(--font-size-xs);
        font-family: var(--font-mono);
        color: var(--color-text-muted);
      }
      .footer {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--space-3);
        padding-top: var(--space-2);
        border-top: 1px solid var(--color-border-default);
      }
      .summary {
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
      }
    `,
  ],
})
export class PromptBuilderComponent implements OnInit {
  readonly roles = input.required<readonly Role[]>();
  readonly paletteBlocks = input.required<readonly BlockSource[]>();
  readonly initialCanvas = input<readonly PlacedBlock[]>([]);
  readonly initialRoleId = input<string>('plan');
  readonly cwds = input.required<readonly string[]>();
  readonly initialCwd = input<string>('');

  readonly run = output<{
    role: Role | null;
    canvas: readonly PlacedBlock[];
    mode: PermissionMode;
    cwd: string;
  }>();
  readonly cwdChange = output<string>();

  protected readonly canvas = signal<readonly PlacedBlock[]>([]);
  protected readonly activeRoleId = signal<string>('plan');
  protected readonly mode = signal<PermissionMode>('default');
  protected readonly modeOverridden = signal<boolean>(false);
  protected readonly tools = signal<readonly string[]>([]);
  protected readonly toolsOverridden = signal<boolean>(false);
  protected readonly cwd = signal<string>('');

  /** Tracks the source the user is currently dragging from the palette. */
  protected readonly draggingSource = signal<BlockSource | null>(null);

  ngOnInit(): void {
    this.canvas.set(this.initialCanvas());
    this.activeRoleId.set(this.initialRoleId());
    this.cwd.set(this.initialCwd());
    const role = this.roles().find((r) => r.id === this.initialRoleId());
    if (role) {
      this.mode.set(role.mode);
      this.tools.set(role.allowedTools);
    }
  }

  protected readonly activeRole = computed(() =>
    this.roles().find((r) => r.id === this.activeRoleId()) ?? null,
  );

  protected onRoleChange(role: Role): void {
    this.activeRoleId.set(role.id);
    if (!this.modeOverridden()) this.mode.set(role.mode);
    if (!this.toolsOverridden()) this.tools.set(role.allowedTools);
  }

  protected onModeChange(m: PermissionMode): void {
    this.modeOverridden.set(true);
    this.mode.set(m);
  }

  protected onToolsChange(tools: readonly string[]): void {
    this.toolsOverridden.set(true);
    this.tools.set(tools);
  }

  protected onDragSource(src: BlockSource): void {
    this.draggingSource.set(src);
  }

  protected onAddContext(): void {
    const id = `ctx-${++counter}`;
    const placed: PlacedBlock = {
      instanceId: id,
      sourceId: 'context-block',
      category: 'context',
      label: 'CLAUDE.md',
      body: 'Before starting, read `CLAUDE.md`.',
      contextPath: 'CLAUDE.md',
    };
    this.canvas.update((c) => [...c, placed]);
  }

  protected onBodyChange({
    instanceId,
    body,
  }: {
    instanceId: string;
    body: string;
  }): void {
    this.canvas.update((c) =>
      c.map((b) => (b.instanceId === instanceId ? { ...b, body } : b)),
    );
  }

  protected onRemove(instanceId: string): void {
    this.canvas.update((c) => c.filter((b) => b.instanceId !== instanceId));
  }

  protected onMoveUp(instanceId: string): void {
    this.canvas.update((c) => moveBy(c, instanceId, -1));
  }

  protected onMoveDown(instanceId: string): void {
    this.canvas.update((c) => moveBy(c, instanceId, +1));
  }

  protected onDropFromPalette({ at }: { at: number }): void {
    const src = this.draggingSource();
    if (!src) return;
    const id = `placed-${++counter}`;
    const placed: PlacedBlock = {
      instanceId: id,
      sourceId: src.id,
      category: src.category,
      label: src.label,
      body: src.body,
    };
    this.canvas.update((c) => {
      const next = [...c];
      next.splice(at, 0, placed);
      return next;
    });
    this.draggingSource.set(null);
  }
}

function moveBy(
  list: readonly PlacedBlock[],
  instanceId: string,
  delta: number,
): readonly PlacedBlock[] {
  const idx = list.findIndex((b) => b.instanceId === instanceId);
  if (idx < 0) return list;
  const target = idx + delta;
  if (target < 0 || target >= list.length) return list;
  const next = [...list];
  const [moved] = next.splice(idx, 1);
  next.splice(target, 0, moved);
  return next;
}
