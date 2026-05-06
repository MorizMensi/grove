import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';

import { ModalComponent } from '../../shared/modal/modal.component';
import { RolesStore } from './state/roles.store';
import { BlocksStore } from './state/blocks.store';
import { DraftsStore } from './state/drafts.store';
import {
  applyMode,
  buildExport,
  parseExport,
  previewImport,
  type ChatExportPayload,
  type ImportMode,
} from './state/import-export';

/**
 * Topbar popover for spec §"Drafts and import/export":
 * "Export produces a JSON blob of `{ roles, blocks, drafts }`;
 * Import lets the user choose merge, replace, or dry-run."
 *
 * The component owns no persistent state of its own — it reads from
 * and writes through RolesStore, BlocksStore, and DraftsStore. The
 * dry-run path computes the merge result without writing back, so
 * the user can preview what an import would change before
 * committing.
 */
@Component({
  selector: 'grove-chat-storage-modal',
  standalone: true,
  imports: [ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <grove-modal
      label="Chat data backup"
      verticalAlign="center"
      style="--modal-width: min(560px, calc(100% - 2rem));"
      (closed)="close.emit()"
    >
      <div class="storage">
        <header class="hd">
          <h2>Backup &amp; restore chat data</h2>
          <button type="button" class="close" (click)="close.emit()" aria-label="Close">
            ×
          </button>
        </header>

        <section class="section">
          <h3>Export</h3>
          <p class="muted">
            Saves your user-defined roles, blocks, and per-cwd drafts
            to a JSON file. Built-in roles and blocks are excluded —
            they ship with Grove and never need backing up.
          </p>
          <button type="button" class="primary" (click)="onExport()">
            Download backup file
          </button>
        </section>

        <section class="section">
          <h3>Import</h3>
          <input
            #file
            type="file"
            accept=".json,application/json"
            class="file-input"
            (change)="onFileChange($event)"
          />
          @if (error(); as e) {
            <p class="err" role="alert">{{ e }}</p>
          }
          @if (parsedPayload()) {
            <fieldset class="modes">
              <legend>Apply mode</legend>
              <label>
                <input
                  type="radio"
                  name="mode"
                  value="merge"
                  [checked]="mode() === 'merge'"
                  (change)="setMode('merge')"
                />
                Merge — keep your local records on collision
              </label>
              <label>
                <input
                  type="radio"
                  name="mode"
                  value="replace"
                  [checked]="mode() === 'replace'"
                  (change)="setMode('replace')"
                />
                Replace — overwrite your local stores entirely
              </label>
              <label>
                <input
                  type="radio"
                  name="mode"
                  value="dry-run"
                  [checked]="mode() === 'dry-run'"
                  (change)="setMode('dry-run')"
                />
                Dry-run — preview only, no changes written
              </label>
            </fieldset>
            @if (preview(); as p) {
              <p class="preview" role="status">
                {{ p.rolesImported }} new role{{ p.rolesImported === 1 ? '' : 's' }}
                · {{ p.blocksImported }} new block{{ p.blocksImported === 1 ? '' : 's' }}
                · {{ p.draftsImported }} new draft{{ p.draftsImported === 1 ? '' : 's' }}
              </p>
            }
            <button
              type="button"
              class="primary"
              [disabled]="mode() === 'dry-run'"
              (click)="onApply()"
            >
              {{ mode() === 'dry-run' ? 'Dry-run preview only' : 'Apply' }}
            </button>
            @if (applied()) {
              <p class="ok" role="status">Imported.</p>
            }
          }
        </section>
      </div>
    </grove-modal>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .storage {
        background: var(--color-bg-elevated);
        padding: var(--space-6);
      }
      .hd {
        display: flex;
        align-items: center;
        margin-bottom: var(--space-4);
      }
      .hd h2 {
        margin: 0;
        font-size: var(--font-size-lg);
        color: var(--color-text-primary);
      }
      .close {
        margin-left: auto;
        appearance: none;
        background: transparent;
        border: 0;
        font-size: 1.4rem;
        line-height: 1;
        color: var(--color-text-secondary);
        cursor: pointer;
      }
      .close:hover {
        color: var(--color-text-primary);
      }
      .section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
        padding: var(--space-3) 0;
        border-top: 1px solid var(--color-border-default);
      }
      .section:first-of-type {
        border-top: 0;
      }
      h3 {
        margin: 0;
        font-size: var(--font-size-base);
        color: var(--color-text-primary);
      }
      .muted {
        margin: 0;
        font-size: var(--font-size-sm);
        color: var(--color-text-secondary);
      }
      .primary {
        align-self: flex-start;
        appearance: none;
        background: var(--color-bg-emphasis);
        color: var(--color-text-on-emphasis);
        border: 0;
        border-radius: var(--radius-md);
        padding: var(--space-2) var(--space-4);
        font-size: var(--font-size-sm);
        font-weight: var(--font-weight-medium);
        cursor: pointer;
      }
      .primary:hover:not(:disabled) {
        filter: brightness(0.92);
      }
      .primary:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .file-input {
        font-size: var(--font-size-sm);
        color: var(--color-text-primary);
      }
      .modes {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
        margin: var(--space-2) 0;
        padding: var(--space-3);
        border: 1px solid var(--color-border-default);
        border-radius: var(--radius-md);
      }
      .modes legend {
        font-size: var(--font-size-sm);
        color: var(--color-text-muted);
        padding: 0 var(--space-2);
      }
      .modes label {
        font-size: var(--font-size-sm);
        color: var(--color-text-primary);
        display: flex;
        align-items: baseline;
        gap: var(--space-2);
      }
      .preview {
        margin: 0;
        font-family: var(--font-mono);
        font-size: var(--font-size-xs);
        color: var(--color-text-secondary);
      }
      .err {
        margin: 0;
        font-size: var(--font-size-sm);
        color: var(--color-error-text);
      }
      .ok {
        margin: 0;
        font-size: var(--font-size-sm);
        color: var(--color-success-text);
      }
    `,
  ],
})
export class ChatStorageModalComponent {
  private readonly rolesStore = inject(RolesStore);
  private readonly blocksStore = inject(BlocksStore);
  private readonly draftsStore = inject(DraftsStore);

  readonly close = output<void>();

  protected readonly mode = signal<ImportMode>('merge');
  protected readonly parsedPayload = signal<ChatExportPayload | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly applied = signal<boolean>(false);

  protected readonly preview = computed(() => {
    const payload = this.parsedPayload();
    if (!payload) return null;
    return previewImport(this.snapshot(), payload, this.mode());
  });

  protected onExport(): void {
    const payload = buildExport(this.snapshot());
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `grove-chat-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  protected async onFileChange(ev: Event): Promise<void> {
    const target = ev.target as HTMLInputElement;
    const file = target.files?.[0];
    if (!file) return;
    this.applied.set(false);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      this.parsedPayload.set(parseExport(json));
      this.error.set(null);
    } catch (err) {
      this.parsedPayload.set(null);
      this.error.set(
        err instanceof Error ? err.message : 'Invalid backup file.',
      );
    }
  }

  protected setMode(mode: ImportMode): void {
    this.mode.set(mode);
    this.applied.set(false);
  }

  protected onApply(): void {
    const payload = this.parsedPayload();
    if (!payload || this.mode() === 'dry-run') return;
    const next = applyMode(this.snapshot(), payload, this.mode());
    this.rolesStore.replaceUserRoles(next.userRoles);
    this.blocksStore.replaceUserBlocks(next.userBlocks);
    this.draftsStore.replaceAll(next.drafts);
    this.applied.set(true);
  }

  private snapshot() {
    return {
      userRoles: this.rolesStore.userRoles(),
      userBlocks: this.blocksStore.userBlocks(),
      drafts: this.draftsStore.drafts(),
    };
  }
}
