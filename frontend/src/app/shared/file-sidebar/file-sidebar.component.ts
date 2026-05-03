import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from "@angular/core";
import { RouterLink } from "@angular/router";
import { HttpErrorResponse } from "@angular/common/http";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { DocumentService, DocumentEntry } from "../../core/services/document.service";
import { DialogService } from "../confirm-dialog/dialog.service";
import { LiveRegionService } from "../live-region/live-region.service";
import { titleFromSegment } from "../../core/utils/title-from-segment";
import { entryQueryParams } from "../../core/utils/entry-link";
import { iconClass } from "../../core/utils/entry-icon";
import { CommandRegistryService } from "../../core/shortcuts/command-registry.service";
import type { Command } from "../../core/shortcuts/command";

/**
 * File-tree sidebar. Headless: receives `entries`, `currentPath`, and
 * `parentPath` from a host (today the document shell, tomorrow a
 * command palette / popup). Owns its own context menu, inline create
 * input, and delete-with-confirm flow. Emits domain events
 * (`fileCreated`, `directoryCreated`, `entryDeleted`) so the host can
 * decide how to react — typically navigate or refresh entries.
 *
 * Routing: rows use `routerLink`. The parent need not inject `Router`;
 * a popup host that wants to suppress navigation can listen to
 * `entryActivated` and close itself (or call `event.preventDefault()`
 * upstream).
 */
@Component({
  selector: "app-file-sidebar",
  standalone: true,
  imports: [RouterLink],
  templateUrl: "./file-sidebar.component.html",
  styleUrl: "./file-sidebar.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: "wiki-sidebar",
    "[class.is-collapsed]": "!open()",
    "(contextmenu)": "openSidebarContextMenu($event)",
  },
})
export class FileSidebarComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly documentService = inject(DocumentService);
  private readonly dialog = inject(DialogService);
  private readonly live = inject(LiveRegionService);
  private readonly commandRegistry = inject(CommandRegistryService);

  readonly entries = input.required<readonly DocumentEntry[]>();
  readonly currentPath = input.required<string>();
  readonly parentPath = input.required<string>();
  readonly open = input<boolean>(true);
  readonly canEdit = input<boolean>(false);

  readonly openChange = output<boolean>();
  readonly entryActivated = output<DocumentEntry>();
  readonly fileCreated = output<{ path: string }>();
  readonly directoryCreated = output<{ path: string }>();
  readonly entryDeleted = output<{ path: string; wasCurrent: boolean }>();

  @ViewChild("createInput") createInputRef?: ElementRef<HTMLInputElement>;
  @ViewChild("contextMenuEl") contextMenuEl?: ElementRef<HTMLElement>;

  /**
   * Floating context menu state. When non-null, a fixed-position menu
   * is rendered at the given viewport coordinates. `entry` is the
   * target row (null when opened on the sidebar itself — only the
   * "New file" / "New folder" items are shown then).
   */
  readonly contextMenu = signal<
    { x: number; y: number; entry: DocumentEntry | null; invoker: HTMLElement | null } | null
  >(null);
  /** Roving-tabindex index inside the open context menu. */
  readonly contextMenuActive = signal(0);

  /**
   * Inline create state. When set, an `<input>` is rendered inside the
   * entries list and submits to `createFile` / `createDirectory` on
   * Enter. Errors live on the same shape so they render in-place.
   */
  readonly creating = signal<{ kind: "file" | "dir"; parentPath: string; value: string; error: string | null } | null>(
    null,
  );

  readonly entryQueryParams = entryQueryParams;
  readonly iconClass = iconClass;
  readonly formatName = titleFromSegment;

  constructor() {
    // Move focus to the active menu item whenever the open menu or its
    // active index changes, so Arrow navigation feels native and
    // screen-readers announce the new item per WAI-ARIA menu pattern.
    effect(() => {
      const menu = this.contextMenu();
      const i = this.contextMenuActive();
      if (!menu) { return; }
      queueMicrotask(() => {
        const root = this.contextMenuEl?.nativeElement;
        const items = root?.querySelectorAll<HTMLElement>("[role='menuitem']");
        items?.[i]?.focus();
      });
    });

    this.registerSidebarCommands();
  }

  /**
   * Register the sidebar's commands. `Alt+N` migrates from a
   * `@HostListener` to the central registry; gating now lives in the
   * command's `when()` predicate. Sidebar row keys (Delete / F2 /
   * Shift+F10) remain on `onRowKeydown` because they only make sense
   * with row focus and are wired through the row's own `(keydown)`.
   */
  private registerSidebarCommands(): void {
    const ids = ["file.new"];
    const commands: Command[] = [
      {
        id: "file.new",
        title: "New file in active folder",
        description: "Open the inline create input in the sidebar",
        category: "File",
        scopes: ["sidebar"],
        defaultBinding: "Alt+N",
        when: () => this.canEdit(),
        run: () => this.beginCreate("file", this.parentPath()),
      },
    ];
    this.commandRegistry.register(commands);
    this.destroyRef.onDestroy(() => this.commandRegistry.unregister(ids));
  }

  entryLink(entry: DocumentEntry): string {
    const base = this.parentPath() ? `/${this.parentPath()}` : "";
    return `${base}/${entry.name}`;
  }

  isCurrentFile(entry: DocumentEntry): boolean {
    const currentName = this.currentPath().split("/").pop() ?? "";
    return entry.name === currentName;
  }

  onEntryClick(entry: DocumentEntry): void {
    this.entryActivated.emit(entry);
    if (!this.isDesktopViewport()) {
      this.openChange.emit(false);
    }
  }

  private isDesktopViewport(): boolean {
    if (typeof window === "undefined" || !window.matchMedia) { return true; }
    return window.matchMedia("(min-width: 768px)").matches;
  }

  // ---------- Context menu ----------

  openEntryContextMenu(event: MouseEvent | KeyboardEvent, entry: DocumentEntry): void {
    if (!this.canEdit()) { return; }
    event.preventDefault();
    const invoker = event.currentTarget as HTMLElement | null;
    const { x, y } = this.menuAnchor(event, invoker);
    this.contextMenu.set({ x, y, entry, invoker });
    this.contextMenuActive.set(0);
  }

  openSidebarContextMenu(event: MouseEvent | KeyboardEvent): void {
    if (!this.canEdit()) { return; }
    event.preventDefault();
    const invoker = event.currentTarget as HTMLElement | null;
    const { x, y } = this.menuAnchor(event, invoker);
    this.contextMenu.set({ x, y, entry: null, invoker });
    this.contextMenuActive.set(0);
  }

  private menuAnchor(event: MouseEvent | KeyboardEvent, invoker: HTMLElement | null): { x: number; y: number } {
    if (event instanceof MouseEvent) {
      return { x: event.clientX, y: event.clientY };
    }
    if (invoker) {
      const rect = invoker.getBoundingClientRect();
      return { x: rect.left + 8, y: rect.bottom };
    }
    return { x: 16, y: 16 };
  }

  closeContextMenu(returnFocus = true): void {
    const menu = this.contextMenu();
    this.contextMenu.set(null);
    if (returnFocus && menu?.invoker && document.body.contains(menu.invoker)) {
      menu.invoker.focus();
    }
  }

  /** Items shown in the currently-open context menu. */
  readonly contextMenuItems = computed<{ id: "new-file" | "new-folder" | "delete"; label: string }[]>(() => {
    const menu = this.contextMenu();
    if (!menu) { return []; }
    const items: { id: "new-file" | "new-folder" | "delete"; label: string }[] = [];
    const onDir = menu.entry?.type === "directory";
    const onBlank = menu.entry === null;
    if (onDir || onBlank) {
      items.push({ id: "new-file", label: "New file" });
      items.push({ id: "new-folder", label: "New folder" });
    }
    if (menu.entry) {
      items.push({ id: "delete", label: "Delete" });
    }
    return items;
  });

  onContextMenuKeydown(event: KeyboardEvent): void {
    const items = this.contextMenuItems();
    if (items.length === 0) { return; }
    const i = this.contextMenuActive();
    if (event.key === "ArrowDown") {
      event.preventDefault();
      this.contextMenuActive.set((i + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      this.contextMenuActive.set((i - 1 + items.length) % items.length);
    } else if (event.key === "Home") {
      event.preventDefault();
      this.contextMenuActive.set(0);
    } else if (event.key === "End") {
      event.preventDefault();
      this.contextMenuActive.set(items.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      this.closeContextMenu();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      this.activateContextMenuItem(items[i].id);
    }
  }

  activateContextMenuItem(id: "new-file" | "new-folder" | "delete"): void {
    const menu = this.contextMenu();
    if (!menu) { return; }
    if (id === "delete" && menu.entry) {
      const entry = menu.entry;
      this.closeContextMenu(false);
      void this.confirmDelete(entry);
      return;
    }
    const kind: "file" | "dir" = id === "new-file" ? "file" : "dir";
    const parent = menu.entry?.type === "directory"
      ? (this.parentPath() ? `${this.parentPath()}/${menu.entry.name}` : menu.entry.name)
      : this.parentPath();
    this.closeContextMenu(false);
    this.beginCreate(kind, parent);
  }

  onRowContextMenu(event: MouseEvent, entry: DocumentEntry): void {
    // Stop bubbling so the host's `(contextmenu)` listener — which
    // opens the blank "New file / New folder" menu — doesn't overwrite
    // the row-targeted state we're about to set. Without this, the
    // Delete item never appears via right-click and users have to
    // reach for Shift+F10 or the Delete key.
    event.stopPropagation();
    this.openEntryContextMenu(event, entry);
  }

  onRowKeydown(event: KeyboardEvent, entry: DocumentEntry): void {
    // Shift+F10 mirrors the platform contextmenu event.
    if (event.shiftKey && event.key === "F10") {
      this.openEntryContextMenu(event, entry);
    } else if (event.key === "Delete" && this.canEdit()) {
      event.preventDefault();
      void this.confirmDelete(entry);
    } else if (event.key === "F2") {
      // Rename is out of scope for v1; announce rather than silently ignore
      // so F2 has a discoverable response and keyboard users understand
      // the missing capability. Tracked for v1.1.
      event.preventDefault();
      this.live.announce("Rename is not available yet");
    }
  }

  // ---------- Create ----------

  beginCreate(kind: "file" | "dir", parentPath: string): void {
    this.creating.set({ kind, parentPath, value: "", error: null });
    // Focus after the next paint. `queueMicrotask` and `setTimeout(0)`
    // can both fire before Angular's signal-driven CD has produced the
    // DOM and populated the @ViewChild — in which case the first call
    // is a no-op and the user has to press Alt+N twice. Two animation
    // frames guarantee CD + layout have both completed.
    requestAnimationFrame(() => requestAnimationFrame(() => this.createInputRef?.nativeElement.focus()));
  }

  cancelCreate(): void {
    this.creating.set(null);
  }

  onCreateInput(value: string): void {
    const prev = this.creating();
    if (!prev) { return; }
    this.creating.set({ ...prev, value, error: null });
  }

  submitCreate(): void {
    const c = this.creating();
    if (!c) { return; }
    const trimmed = c.value.trim();
    if (!trimmed) {
      this.creating.set({ ...c, error: "Name required" });
      return;
    }
    const name = c.kind === "file" && !trimmed.includes(".") ? `${trimmed}.md` : trimmed;
    if (name.includes("/") || name.startsWith(".")) {
      this.creating.set({ ...c, error: "Invalid name" });
      return;
    }
    const fullPath = c.parentPath ? `${c.parentPath}/${name}` : name;
    const obs = c.kind === "file"
      ? this.documentService.createFile(fullPath)
      : this.documentService.createDirectory(fullPath);
    obs.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.creating.set(null);
        if (c.kind === "file") {
          this.live.announce(`Created ${name}`);
          this.fileCreated.emit({ path: fullPath });
        } else {
          this.live.announce(`Created folder ${name}`);
          this.directoryCreated.emit({ path: fullPath });
        }
      },
      error: (err: HttpErrorResponse) => {
        const code = err.error?.error as string | undefined;
        const msg = code === "parent-missing"
          ? "Create the folder first."
          : code === "exists"
          ? "Already exists."
          : code === "bad-name"
          ? "Invalid name."
          : "Could not create.";
        this.creating.set({ ...c, error: msg });
      },
    });
  }

  // ---------- Delete ----------

  private async confirmDelete(entry: DocumentEntry): Promise<void> {
    const label = entry.type === "directory" ? "folder" : "file";
    const choice = await this.dialog.confirm({
      title: `Delete ${label}?`,
      body: `Delete ${label} "${entry.name}"? This cannot be undone.`,
      actions: [
        { id: "delete", label: "Delete", primary: true },
        { id: "cancel", label: "Cancel" },
      ],
    });
    if (choice !== "delete") { return; }

    // Listing entries carry the stem in `name` and the extension separately
    // (e.g. `{ name: "how-it-works", extension: "md" }`). The DELETE endpoint
    // needs the real filename on disk, so rejoin them for files.
    const leafName = entry.type === "file" && entry.extension
      ? `${entry.name}.${entry.extension}`
      : entry.name;
    const fullPath = this.parentPath() ? `${this.parentPath()}/${leafName}` : leafName;
    const wasCurrent = this.isCurrentFile(entry);
    this.documentService
      .deleteEntry(fullPath)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.live.announce(`Deleted ${entry.name}`);
          this.entryDeleted.emit({ path: fullPath, wasCurrent });
        },
        error: (err: HttpErrorResponse) => {
          const code = err.error?.error as string | undefined;
          const msg = code === "not-empty"
            ? "Folder is not empty."
            : code === "not-found"
            ? "Already gone."
            : "Could not delete.";
          this.live.announce(msg);
        },
      });
  }

  // ---------- Outside click ----------

  /** Closes the context menu on outside click. */
  @HostListener("document:click", ["$event"])
  onDocumentClick(event: MouseEvent): void {
    const menu = this.contextMenu();
    if (!menu) { return; }
    const target = event.target as HTMLElement | null;
    if (target && target.closest(".context-menu")) { return; }
    this.closeContextMenu(false);
  }
}
