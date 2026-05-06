import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  OnInit,
  output,
  signal,
  untracked,
} from '@angular/core';

import { PresetPaletteComponent } from './preset-palette.component';
import { PromptCanvasComponent } from './prompt-canvas.component';
import { assemblePrompt } from './assemble-prompt';
import { RoleBarComponent } from '../prompt-atoms/role-bar.component';
import { RunButtonComponent } from '../prompt-atoms/run-button.component';
import { PromptPreviewComponent } from '../prompt-atoms/prompt-preview.component';
import { BlocksStore } from '../state/blocks.store';
import { DEFAULT_ROLE_ID } from '../state/roles.builtin';
import { RolesStore } from '../state/roles.store';
import { DraftsStore } from '../state/drafts.store';
import { ChatDrawerStore } from '../state/chat-drawer.store';
import { CapabilitiesService } from '../../../core/services/capabilities.service';
import type {
  BlockSource,
  PermissionMode,
  PlacedBlock,
  PromptSpec,
  Role,
} from '@shared/types/chat';

let counter = 1000;

/**
 * The prompt-builder shell. Composes role bar + palette + canvas +
 * preview + run button, and reads roles + blocks from the store
 * layer instead of taking them as inputs. The canvas, mode, and
 * tools state is autosaved per cwd through DraftsStore so reloading
 * or switching cwds preserves in-flight work.
 *
 * The shell still accepts `cwds` and `initialCwd` as inputs because
 * those come from the server's allowlist, not from localStorage.
 * Phase 3 (chat.service) will replace those inputs with a service
 * subscription; the seam is intentionally local to this shell so
 * the picker atoms below never need to change.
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
    <div
      class="builder"
      [class.palette-collapsed]="paletteCollapsed()"
      [style.--palette-w.px]="paletteWidth()"
    >
      <grove-chat-role-bar
        class="role"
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
        (cwdChange)="onCwdChange($event)"
        (toolsChange)="onToolsChange($event)"
        (saveCurrent)="onSaveCurrent()"
      ></grove-chat-role-bar>

      <section class="composer">
        <div class="canvas-header">
          <h2 class="section-title">Prompt canvas</h2>
          <span class="count">{{ canvas().length }} block{{ canvas().length === 1 ? '' : 's' }}</span>
        </div>
        <grove-chat-prompt-canvas
          [canvas]="canvas()"
          [cwd]="cwd()"
          [pendingFocus]="pendingFocusId()"
          (bodyChange)="onBodyChange($event)"
          (contextPathChange)="onContextPathChange($event)"
          (remove)="onRemove($event)"
          (moveUp)="onMoveUp($event)"
          (moveDown)="onMoveDown($event)"
          (dropFromPalette)="onDropFromPalette($event)"
          (createFreeform)="onCreateFreeform($event)"
          (split)="onSplit($event)"
          (mergeWithPrev)="onMergeWithPrev($event)"
        ></grove-chat-prompt-canvas>

        <grove-chat-prompt-preview
          [role]="activeRole()"
          [canvas]="canvas()"
          [initiallyOpen]="false"
        ></grove-chat-prompt-preview>

        <footer class="footer">
          <span class="summary">
            {{ activeRole()?.label }} · {{ mode() }} · {{ cwd() }}
          </span>
          <div class="footer-actions">
            <button
              type="button"
              class="ghost"
              [disabled]="canvas().length === 0"
              (click)="onClear()"
            >
              Clear
            </button>
            <grove-chat-run-button
              label="Run"
              [disabled]="runDisabledReason() !== null"
              [disabledReason]="runDisabledReasonText()"
              (run)="onRunClick()"
            ></grove-chat-run-button>
          </div>
        </footer>
      </section>

      @if (!paletteCollapsed()) {
        <button
          type="button"
          class="col-splitter"
          aria-label="Resize preset palette"
          aria-orientation="vertical"
          (mousedown)="onColResizeStart($event)"
          (keydown)="onColResizeKey($event)"
        ></button>
      }

      <aside class="palette" [attr.aria-label]="'Preset palette'">
        <header class="palette-hd">
          @if (!paletteCollapsed()) {
            <h2 class="section-title">Preset palette</h2>
          }
          <button
            type="button"
            class="palette-toggle"
            [attr.aria-expanded]="!paletteCollapsed()"
            [attr.aria-label]="paletteCollapsed() ? 'Expand preset palette' : 'Collapse preset palette'"
            [title]="paletteCollapsed() ? 'Expand presets' : 'Collapse presets'"
            (click)="onTogglePalette()"
          >
            <i
              class="bi"
              [class.bi-chevron-double-right]="!paletteCollapsed()"
              [class.bi-chevron-double-left]="paletteCollapsed()"
              aria-hidden="true"
            ></i>
          </button>
        </header>
        @if (!paletteCollapsed()) {
          <grove-chat-preset-palette
            [blocks]="paletteBlocks()"
            (dragStart)="onDragSource($event)"
            (addContext)="onAddContext()"
          ></grove-chat-preset-palette>
        } @else {
          <ul class="palette-strip" aria-label="Presets (collapsed)">
            @for (b of paletteBlocks(); track b.id) {
              <li
                class="strip-item"
                draggable="true"
                [attr.title]="b.label"
                [attr.aria-label]="b.label"
                (dragstart)="onDragSource(b)"
              >
                <span class="strip-dot" aria-hidden="true">●</span>
              </li>
            }
          </ul>
        }
      </aside>
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        height: 100%;
        min-height: 0;
      }
      .builder {
        display: grid;
        grid-template-columns: minmax(0, 1fr) 6px var(--palette-w, 280px);
        grid-template-rows: auto minmax(0, 1fr);
        grid-template-areas:
          'role role role'
          'composer split palette';
        gap: var(--space-2);
        height: 100%;
        min-height: 0;
      }
      .builder.palette-collapsed {
        grid-template-columns: minmax(0, 1fr) 0 40px;
      }
      .role { grid-area: role; }
      .col-splitter {
        grid-area: split;
        appearance: none;
        background: transparent;
        border: 0;
        padding: 0;
        cursor: ew-resize;
        align-self: stretch;
        border-left: 1px solid var(--color-border-default);
      }
      .col-splitter:hover,
      .col-splitter:focus-visible {
        background: var(--color-border-focus);
        opacity: 0.4;
        outline: none;
      }
      .composer {
        grid-area: composer;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        min-width: 0;
        min-height: 0;
        overflow-y: auto;
      }
      .palette {
        grid-area: palette;
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        min-width: 0;
        min-height: 0;
        padding-left: var(--space-3);
        overflow: hidden;
      }
      .palette > grove-chat-preset-palette {
        display: block;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
      }
      .builder.palette-collapsed .palette {
        padding-left: var(--space-1);
        align-items: center;
      }
      .palette-hd {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--space-2);
        min-height: 24px;
      }
      .builder.palette-collapsed .palette-hd {
        justify-content: center;
      }
      .palette-toggle {
        appearance: none;
        background: transparent;
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-sm);
        color: var(--color-text-muted);
        cursor: pointer;
        padding: 2px 6px;
        font-size: var(--font-size-xs);
      }
      .palette-toggle:hover {
        border-color: var(--color-border-strong);
        color: var(--color-text-primary);
      }
      .palette-toggle:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .palette-strip {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        align-items: center;
        flex: 1;
        min-height: 0;
        overflow-y: auto;
      }
      .strip-item {
        width: 28px;
        height: 28px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--color-border-default);
        background: var(--color-bg-surface);
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: grab;
        color: var(--color-text-muted);
      }
      .strip-item:hover {
        border-color: var(--color-border-strong);
        color: var(--color-text-primary);
      }
      .strip-dot {
        font-size: 8px;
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
      .footer-actions {
        display: inline-flex;
        gap: var(--space-2);
        align-items: center;
      }
      .summary {
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
      }
      .ghost {
        appearance: none;
        background: transparent;
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-3);
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
        cursor: pointer;
      }
      .ghost:hover:not(:disabled) {
        border-color: var(--color-border-strong);
        color: var(--color-text-primary);
      }
      .ghost:focus-visible {
        outline: 2px solid var(--color-border-focus);
        outline-offset: 2px;
      }
      .ghost:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
    `,
  ],
})
export class PromptBuilderComponent implements OnInit {
  private readonly rolesStore = inject(RolesStore);
  private readonly blocksStore = inject(BlocksStore);
  private readonly draftsStore = inject(DraftsStore);
  private readonly capabilitiesService = inject(CapabilitiesService);
  private readonly drawerStore = inject(ChatDrawerStore);
  protected readonly paletteCollapsed = this.drawerStore.paletteCollapsed;
  protected readonly paletteWidth = this.drawerStore.paletteWidth;

  protected onTogglePalette(): void {
    this.drawerStore.setPaletteCollapsed(!this.paletteCollapsed());
  }

  protected onColResizeStart(event: MouseEvent): void {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = this.paletteWidth();
    const onMove = (e: MouseEvent) => {
      const delta = startX - e.clientX;
      this.drawerStore.setPaletteWidth(startWidth + delta);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  protected onColResizeKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 64 : 16;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.drawerStore.setPaletteWidth(this.paletteWidth() + step);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.drawerStore.setPaletteWidth(this.paletteWidth() - step);
    }
  }

  readonly initialCanvas = input<readonly PlacedBlock[]>([]);
  readonly initialRoleId = input<string>(DEFAULT_ROLE_ID);
  readonly cwds = input.required<readonly string[]>();
  readonly initialCwd = input<string>('');

  /**
   * Emits the full `PromptSpec` shape (spec §"Two JSON shapes"). The
   * shell forwards the spec to chat.service after resolving the role
   * id to a Role record (for prefix + disallowedTools +
   * systemPromptAddendum) and assembling the prompt string.
   */
  readonly run = output<PromptSpec>();
  readonly cwdChange = output<string>();

  /** Roles + blocks come from the stores so user-owned records show up. */
  readonly roles = this.rolesStore.roles;
  readonly paletteBlocks = this.blocksStore.blocks;

  protected readonly canvas = signal<readonly PlacedBlock[]>([]);
  protected readonly activeRoleId = signal<string>(DEFAULT_ROLE_ID);
  protected readonly mode = signal<PermissionMode>('default');
  protected readonly modeOverridden = signal<boolean>(false);
  protected readonly tools = signal<readonly string[]>([]);
  protected readonly toolsOverridden = signal<boolean>(false);
  protected readonly cwd = signal<string>('');

  /** Set after the first hydrate so the autosave effect doesn't fire eagerly. */
  private hydrated = false;

  /** Tracks the source the user is currently dragging from the palette. */
  protected readonly draggingSource = signal<BlockSource | null>(null);

  /** instanceId of a block that should auto-focus after the next render. */
  protected readonly pendingFocusId = signal<string | null>(null);

  constructor() {
    /* Persist a draft whenever any tracked piece of state changes. */
    effect(() => {
      const cwd = this.cwd();
      const canvas = this.canvas();
      const roleId = this.activeRoleId();
      const mode = this.mode();
      const tools = this.tools();
      if (!this.hydrated || !cwd) return;
      const draft: PromptSpec = {
        role: roleId,
        mode,
        allowedTools: tools,
        cwd,
        blocks: canvas,
      };
      this.draftsStore.set(cwd, draft);
    });

    /* Lazy adoption: `initialCwd` is fed by the chat-drawer's async
     * `listCwds()` call, so it's empty at first paint. Once the real
     * default arrives, adopt it — but only if the user hasn't picked
     * a cwd themselves in the meantime.
     *
     * IMPORTANT: the draft lookup runs inside `untracked()` so this
     * effect does not subscribe to `_drafts`. Without that, the
     * chain adoption→cwd write→autosave→drafts write→adoption
     * re-run→… froze the tab on "+ New run" once `/cwds` started
     * succeeding. We only need this effect to react to `initialCwd`
     * arriving late; the draft + hydrate state belongs to the cwd
     * we're adopting now and should not re-fire on every autosave. */
    effect(() => {
      const incoming = this.initialCwd();
      if (incoming.length === 0) return;
      if (this.cwd().length > 0) return;
      this.cwd.set(incoming);
      untracked(() => {
        const draft = this.draftsStore.get(incoming);
        if (draft) this.hydrateFromDraft(draft);
      });
    });
  }

  ngOnInit(): void {
    const cwd = this.initialCwd();
    this.cwd.set(cwd);

    const draft = cwd ? this.draftsStore.get(cwd) : undefined;
    if (draft) {
      this.hydrateFromDraft(draft);
    } else {
      this.canvas.set(this.initialCanvas());
      this.activeRoleId.set(this.initialRoleId());
      const role = this.roles().find((r) => r.id === this.initialRoleId());
      if (role) {
        this.mode.set(role.mode);
        this.tools.set(role.allowedTools);
      }
    }
    this.hydrated = true;
  }

  protected readonly activeRole = computed(() =>
    this.roles().find((r) => r.id === this.activeRoleId()) ?? null,
  );

  /**
   * Spec §"Run button" line 1295-1297: disabled when assembled length
   * is 0, no cwd, or --allow-chat is absent. Reason flows through to
   * the title= tooltip on the button so the user understands why the
   * primary action is unavailable.
   */
  protected readonly runDisabledReason = computed<
    'no-capability' | 'no-cwd' | 'empty' | null
  >(() => {
    if (!this.capabilitiesService.capabilities().supports.chat) {
      return 'no-capability';
    }
    if (this.cwd().trim().length === 0) return 'no-cwd';
    const assembled = assemblePrompt(
      this.activeRole(),
      this.canvas(),
      /* tail */ '',
    );
    if (assembled.length === 0) return 'empty';
    return null;
  });

  protected readonly runDisabledReasonText = computed<string | null>(() => {
    switch (this.runDisabledReason()) {
      case 'no-capability':
        return '`--allow-chat` not enabled';
      case 'no-cwd':
        return 'Pick a working directory first';
      case 'empty':
        return 'Empty prompt';
      default:
        return null;
    }
  });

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

  protected onCwdChange(cwd: string): void {
    if (cwd === this.cwd()) return;
    const prev = this.cwd();
    this.cwd.set(cwd);
    this.cwdChange.emit(cwd);
    /* Switching cwd swaps drafts: rehydrate from the new cwd's draft.
     * If we're just adopting a cwd for the first time (prev empty),
     * keep whatever the user has typed so far instead of wiping it. */
    const draft = this.draftsStore.get(cwd);
    if (draft) {
      this.hydrateFromDraft(draft);
    } else if (prev.length > 0) {
      this.canvas.set([]);
      this.modeOverridden.set(false);
      this.toolsOverridden.set(false);
      const role = this.activeRole();
      if (role) {
        this.mode.set(role.mode);
        this.tools.set(role.allowedTools);
      }
    }
  }

  protected onSaveCurrent(): void {
    const role = this.activeRole();
    const baseLabel = role ? `${role.label} (saved)` : 'Saved role';
    this.rolesStore.saveCurrentAsRole({
      label: baseLabel,
      prefix: role?.prefix ?? '',
      mode: this.mode(),
      allowedTools: this.tools(),
      canvasSnapshot: this.canvas(),
    });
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

  protected onClear(): void {
    this.canvas.set([]);
    const cwd = this.cwd();
    if (cwd) this.draftsStore.clear(cwd);
  }

  protected onRunClick(): void {
    this.run.emit({
      role: this.activeRoleId(),
      mode: this.mode(),
      allowedTools: this.tools(),
      cwd: this.cwd(),
      blocks: this.canvas(),
    });
  }

  protected onSplit(payload: {
    instanceId: string;
    above: string;
    below: string;
  }): void {
    const newId = `placed-${++counter}`;
    this.canvas.update((c) =>
      splitFreeformAt(c, { ...payload, newId }),
    );
    /* Pulse focus on the new block, then clear so the autofocus
     * input doesn't stay latched on (the freeform-block consumes
     * it once in ngAfterViewInit; clearing keeps the signal
     * semantically one-shot). */
    this.pendingFocusId.set(newId);
    setTimeout(() => this.pendingFocusId.set(null));
  }

  protected onMergeWithPrev(payload: { instanceId: string }): void {
    this.canvas.update((c) => mergeFreeformInto(c, payload.instanceId));
  }

  protected onCreateFreeform(payload: { initialBody?: string }): void {
    const id = `placed-${++counter}`;
    const placed: PlacedBlock = {
      instanceId: id,
      sourceId: null,
      category: null,
      label: null,
      body: payload.initialBody ?? '',
    };
    this.canvas.update((c) => [...c, placed]);
    this.pendingFocusId.set(id);
    /* See onSplit. */
    setTimeout(() => this.pendingFocusId.set(null));
  }

  protected onContextPathChange(payload: {
    instanceId: string;
    path: string;
  }): void {
    this.canvas.update((c) =>
      c.map((b) =>
        b.instanceId === payload.instanceId
          ? { ...b, contextPath: payload.path, label: payload.path }
          : b,
      ),
    );
  }

  private hydrateFromDraft(draft: PromptSpec): void {
    this.canvas.set(draft.blocks ?? []);
    if (draft.role) this.activeRoleId.set(draft.role);
    const role = this.roles().find((r) => r.id === draft.role);
    if (draft.mode) {
      this.mode.set(draft.mode);
      this.modeOverridden.set(role ? draft.mode !== role.mode : true);
    } else if (role) {
      this.mode.set(role.mode);
      this.modeOverridden.set(false);
    }
    if (draft.allowedTools) {
      this.tools.set(draft.allowedTools);
      this.toolsOverridden.set(
        role ? !sameTools(draft.allowedTools, role.allowedTools) : true,
      );
    } else if (role) {
      this.tools.set(role.allowedTools);
      this.toolsOverridden.set(false);
    }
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

function splitFreeformAt(
  list: readonly PlacedBlock[],
  payload: {
    instanceId: string;
    above: string;
    below: string;
    newId: string;
  },
): readonly PlacedBlock[] {
  const idx = list.findIndex((b) => b.instanceId === payload.instanceId);
  if (idx < 0) return list;
  const orig = list[idx];
  const above: PlacedBlock = { ...orig, body: payload.above };
  const below: PlacedBlock = {
    instanceId: payload.newId,
    sourceId: null,
    category: null,
    label: null,
    body: payload.below,
  };
  const next = [...list];
  next.splice(idx, 1, above, below);
  return next;
}

function mergeFreeformInto(
  list: readonly PlacedBlock[],
  instanceId: string,
): readonly PlacedBlock[] {
  const idx = list.findIndex((b) => b.instanceId === instanceId);
  if (idx <= 0) return list;
  const prev = list[idx - 1];
  const curr = list[idx];
  /* Only merge two free-forms; otherwise leave untouched and let
   * the user use the remove button. */
  const isFreeform = (b: PlacedBlock) =>
    b.category === null && b.label === null && !b.contextPath;
  if (!isFreeform(prev) || !isFreeform(curr)) return list;
  const merged: PlacedBlock = {
    ...prev,
    body: prev.body.length === 0
      ? curr.body
      : curr.body.length === 0
        ? prev.body
        : `${prev.body}\n${curr.body}`,
  };
  const next = [...list];
  next.splice(idx - 1, 2, merged);
  return next;
}

function sameTools(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  for (const tool of b) if (!setA.has(tool)) return false;
  return true;
}
