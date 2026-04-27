import {
  Component,
  DestroyRef,
  HostListener,
  ViewChild,
  computed,
  effect,
  inject,
  OnInit,
  signal,
} from "@angular/core";
import { ActivatedRoute, Router, RouterLink } from "@angular/router";
import { DomSanitizer, SafeResourceUrl, Title } from "@angular/platform-browser";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { GroveMarkComponent } from "../../shared/grove-mark/grove-mark.component";
import { ThemeSwitcherComponent } from "../../shared/theme-switcher/theme-switcher.component";
import { WikiFooterComponent } from "../../shared/wiki-footer/wiki-footer.component";
import {
  DocumentService,
  DocumentEntry,
} from "../../core/services/document.service";
import { CapabilitiesService } from "../../core/services/capabilities.service";
import { previewKindFor, hasDualViewFor } from "../../core/constants/file-types";
import { FilePreviewComponent, ViewerMode } from "../../shared/file-preview/file-preview.component";
import { titleFromSegment } from "../../core/utils/title-from-segment";
import { entryQueryParams, routeForFilePath } from "../../core/utils/entry-link";
import { iconClass } from "../../core/utils/entry-icon";
import { CONTENT_URL_PREFIX } from "@shared/content-url";
import { environment } from "../../../environments/environment";
import { EditorComponent } from "../editor/editor.component";
import { SaveService } from "../editor/save.service";
import { DialogService } from "../../shared/confirm-dialog/dialog.service";
import { LiveRegionService } from "../../shared/live-region/live-region.service";
import { HelpDialogComponent } from "../../shared/help-dialog/help-dialog.component";
import { HELP_MARKDOWN } from "../../shared/help-dialog/help-content";
import { FileSidebarComponent } from "../../shared/file-sidebar/file-sidebar.component";

type ShellMode = "loading" | "directory" | "file" | "file-edit" | "not-found";

@Component({
  selector: "app-document-shell",
  standalone: true,
  imports: [
    FilePreviewComponent,
    RouterLink,
    GroveMarkComponent,
    ThemeSwitcherComponent,
    WikiFooterComponent,
    EditorComponent,
    HelpDialogComponent,
    FileSidebarComponent,
  ],
  templateUrl: "./document-shell.component.html",
  styles: [":host { display: block; height: 100%; }"],
  styleUrl: "./document-shell.component.scss",
  host: {
    "[class.zen-mode]": "zenMode()",
  },
})
export class DocumentShellComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  private readonly destroyRef = inject(DestroyRef);
  private readonly documentService = inject(DocumentService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly capabilitiesService = inject(CapabilitiesService);
  private readonly titleService = inject(Title);
  private readonly saveService = inject(SaveService);
  private readonly dialog = inject(DialogService);
  private readonly live = inject(LiveRegionService);

  readonly capabilities = this.capabilitiesService.capabilities;
  readonly siteName = this.documentService.siteName;
  readonly isWikiMode = environment.mode === "wiki";
  readonly save = this.saveService;

  mode: ShellMode = "loading";
  fileType: "text" | "image" | "video" | "audio" | "pdf" | "svg" | "html" = "text";
  mediaUrl = "";
  safeMediaUrl: SafeResourceUrl = "";
  entries: DocumentEntry[] = [];
  breadcrumbs: { label: string; path: string }[] = [];
  title = "";
  readonly pageTitle = signal("");
  markdown: string | null = null;
  readonly currentPath = signal<string>("");
  sidebarEntries: DocumentEntry[] = [];
  readonly sidebarOpen = signal(this.isDesktopViewport());
  readonly zenMode = signal(false);
  readonly helpOpen = signal(false);
  readonly helpContent = HELP_MARKDOWN;
  parentPath = "";
  readonly extension = signal<string>("");
  readonly viewerMode = signal<ViewerMode>("preview");
  readonly hasDualView = computed(() => hasDualViewFor(this.extension()));
  sourceText: string | null = null;

  readonly editBuffer = signal<string>("");
  /**
   * Whether the pencil/edit affordance applies to the current view.
   *
   * Intentionally a plain method, not `computed()`: it reads `this.mode`
   * which is a plain field (not a signal), so a `computed` would
   * memoize against only the tracked signals (`extension`) and stay
   * stale when `mode` transitions from `"loading"` → `"file"` without
   * any signal dependency changing. CheckAlways re-invokes this on
   * each cycle, which is cheap (two string compares).
   */
  isEditableFile(): boolean {
    if (this.mode !== "file" && this.mode !== "file-edit") { return false; }
    const ext = this.extension();
    return ext === "" || ext === "md";
  }

  @ViewChild(EditorComponent) editorRef?: EditorComponent;

  constructor() {
    effect(() => {
      const site = this.siteName();
      const page = this.pageTitle();
      this.titleService.setTitle(page ? `${page} · ${site}` : site);
    });
  }

  ngOnInit(): void {
    this.route.url
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((segments) => {
        const filePath = segments.map((s) => s.path).join("/");
        this.extension.set(
          this.route.snapshot.queryParamMap.get("extension") ?? "",
        );
        this.currentPath.set(filePath);
        this.mode = "loading";
        this.markdown = null;
        this.fileType = "text";
        this.mediaUrl = "";
        this.safeMediaUrl = "";
        this.entries = [];
        this.sidebarEntries = [];
        this.pageTitle.set("");
        this.viewerMode.set("preview");
        this.sourceText = null;
        this.saveService.markDirty(false);
        this.saveService.clearConflict();
        this.buildBreadcrumbs(filePath);

        const ext = this.extension();
        if (ext && ext !== "md") {
          this.loadFileWithExtension(filePath, ext);
        } else {
          const requestPath = filePath;
          this.documentService
            .listDirectory(filePath)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (listing) => {
                if (this.currentPath() !== requestPath) return;
                this.entries = listing.entries;
                this.title = filePath
                  ? titleFromSegment(filePath.split("/").pop()!)
                  : "Documents";
                this.pageTitle.set(filePath ? this.title : "");
                this.mode = "directory";
              },
              error: () => {
                this.loadFileWithExtension(filePath, "md");
              },
            });
        }
      });
  }

  private loadFileWithExtension(filePath: string, extension: string): void {
    const requestPath = filePath;
    const filename = filePath.split("/").pop() ?? "";
    this.title = titleFromSegment(filename);
    this.pageTitle.set(this.title);
    const ext = extension.toLowerCase();
    const kind = previewKindFor(ext);

    if (kind && kind !== "svg" && kind !== "html") {
      this.fileType = kind;
      this.mediaUrl = `${CONTENT_URL_PREFIX}/${filePath}.${extension}`;
      if (kind === "pdf") {
        this.safeMediaUrl = this.sanitizer.bypassSecurityTrustResourceUrl(
          this.mediaUrl,
        );
      }
      this.mode = "file";
      this.loadSidebarEntries(filePath);
      return;
    }

    if (kind === "svg") {
      this.fileType = "svg";
      this.mediaUrl = `${CONTENT_URL_PREFIX}/${filePath}.${extension}`;
    } else if (kind === "html") {
      this.fileType = "html";
      this.mediaUrl = `${CONTENT_URL_PREFIX}/${filePath}.${extension}`;
      this.safeMediaUrl = this.sanitizer.bypassSecurityTrustResourceUrl(
        this.mediaUrl,
      );
    }

    this.documentService
      .getFileContent(filePath, extension)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (content) => {
          if (this.currentPath() !== requestPath) return;
          if (kind === "html" || kind === "svg") {
            this.sourceText = content;
          } else if (extension === "md") {
            this.markdown = content;
          } else {
            this.markdown = "```" + extension + "\n" + content + "\n```";
          }
          this.mode = "file";
          this.loadSidebarEntries(filePath);
          const fragment = this.route.snapshot.fragment;
          if (fragment) this.scrollToFragment(fragment);
        },
        error: () => {
          this.mode = "not-found";
        },
      });
  }

  private scrollToFragment(fragment: string): void {
    const deadline = performance.now() + 2000;
    const tryScroll = () => {
      const el = document.getElementById(fragment);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (performance.now() < deadline) {
        requestAnimationFrame(tryScroll);
      }
    };
    requestAnimationFrame(tryScroll);
  }

  private loadSidebarEntries(filePath: string): void {
    const segments = filePath.split("/").filter(Boolean);
    segments.pop();
    this.parentPath = segments.join("/");

    this.documentService
      .listDirectory(this.parentPath)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (listing) => {
          if (this.currentPath() !== filePath) return;
          this.sidebarEntries = listing.entries;
        },
        error: () => {
          this.sidebarEntries = [];
        },
      });
  }

  private buildBreadcrumbs(filePath: string): void {
    const parts = filePath.split("/").filter(Boolean);
    this.breadcrumbs = [{ label: "Documents", path: "/" }];
    let accumulated = "";
    for (const part of parts) {
      accumulated += "/" + part;
      this.breadcrumbs.push({
        label: titleFromSegment(part),
        path: accumulated,
      });
    }
  }

  formatName(name: string): string {
    return titleFromSegment(name);
  }

  entryLink(entry: DocumentEntry): string {
    const base = this.currentPath() ? `/${this.currentPath()}` : "";
    return `${base}/${entry.name}`;
  }

  readonly entryQueryParams = entryQueryParams;

  get actionPath(): string {
    return this.mode === "directory" ? this.currentPath() : this.parentPath;
  }

  openExternal(action: "terminal" | "claude"): void {
    this.documentService.openExternal(action, this.actionPath).subscribe();
  }

  toggleSidebar(): void {
    this.sidebarOpen.update((open) => !open);
  }

  closeSidebarOnMobile(): void {
    if (!this.isDesktopViewport()) {
      this.sidebarOpen.set(false);
    }
  }

  onFileCreated(event: { path: string }): void {
    // The sidebar emits the disk path (e.g. `folder/sth.md`). Routes use
    // the stem-only convention with `?extension=<ext>` for non-markdown
    // files, mirroring sidebar links — so a freshly-created file lands
    // on the same URL it would resolve to when clicked.
    const { url, queryParams } = routeForFilePath(event.path);
    void this.router.navigate([url], queryParams ? { queryParams } : undefined);
  }

  onDirectoryCreated(): void {
    this.loadSidebarEntries(this.currentPath());
  }

  onEntryDeleted(event: { path: string; wasCurrent: boolean }): void {
    if (event.wasCurrent) {
      this.saveService.markDirty(false);
      void this.router.navigateByUrl(this.parentPath ? `/${this.parentPath}` : "/");
    } else {
      this.loadSidebarEntries(this.currentPath());
    }
  }

  private isDesktopViewport(): boolean {
    if (typeof window === "undefined" || !window.matchMedia) { return true; }
    return window.matchMedia("(min-width: 768px)").matches;
  }

  setViewerMode(mode: ViewerMode): void {
    this.viewerMode.set(mode);
  }

  readonly assetBase = computed<readonly string[]>(() =>
    this.currentPath().split("/").filter(Boolean).slice(0, -1),
  );

  readonly iconClass = iconClass;

  // ---------- Editor integration ----------

  /**
   * Disk path including the real file extension. The URL for a markdown
   * file is the stem (`/how-it-works`), so `currentPath()` returns
   * `"how-it-works"` and the `extension` query param is empty. The
   * `/api/documents/raw` and `/api/documents` PUT endpoints need the
   * actual filename (`how-it-works.md`); fall back to `md` when the
   * route did not carry an extension.
   */
  private effectivePath(): string {
    const ext = this.extension() || "md";
    return `${this.currentPath()}.${ext}`;
  }

  togglePencil(): void {
    if (this.mode === "file") {
      void this.enterEditMode();
    } else if (this.mode === "file-edit") {
      void this.exitEditMode();
    }
  }

  toggleZenMode(): void {
    this.zenMode.update((z) => !z);
  }

  openHelp(): void {
    this.helpOpen.set(true);
  }

  closeHelp(): void {
    this.helpOpen.set(false);
  }

  toggleHelp(): void {
    this.helpOpen.update((open) => !open);
  }

  private enterEditMode(): void {
    const path = this.effectivePath();
    const guardPath = this.currentPath();
    this.documentService
      .getRawFile(path)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (raw) => {
          if (this.currentPath() !== guardPath) { return; }
          this.editBuffer.set(raw.content);
          this.saveService.reset(raw.mtime);
          this.mode = "file-edit";
        },
        error: () => {
          this.live.announce("Could not load file for editing");
        },
      });
  }

  async exitEditMode(): Promise<void> {
    const resolved = await this.resolveDirtyState();
    if (resolved) {
      this.mode = "file";
    }
  }

  onEditorContentChange(content: string): void {
    this.editBuffer.set(content);
  }

  onEditorDirtyChange(isDirty: boolean): void {
    this.saveService.markDirty(isDirty);
  }

  async onSaveRequested(event: { content: string }): Promise<void> {
    const outcome = await this.saveService.save(this.effectivePath(), event.content);
    if (outcome === "ok") {
      this.editorRef?.markSaved(event.content);
      // Keep the preview in sync so exiting edit mode shows the saved bytes.
      this.markdown = event.content;
    }
  }

  reloadAfterConflict(): void {
    const path = this.effectivePath();
    const guardPath = this.currentPath();
    this.documentService
      .getRawFile(path)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (raw) => {
          if (this.currentPath() !== guardPath) { return; }
          this.editorRef?.replaceBuffer(raw.content);
          this.editBuffer.set(raw.content);
          this.markdown = raw.content;
          this.saveService.reset(raw.mtime);
          this.live.announce("Reloaded from disk");
        },
        error: () => {
          this.live.announce('Could not reload from disk');
        },
      });
  }

  dismissConflict(): void {
    this.saveService.clearConflict();
  }

  async overwriteAfterConflict(): Promise<void> {
    const outcome = await this.saveService.overwrite(
      this.effectivePath(),
      this.editBuffer(),
    );
    if (outcome === 'ok') {
      this.editorRef?.markSaved(this.editBuffer());
      this.markdown = this.editBuffer();
    }
  }

  // ---------- Global keyboard shortcuts ----------

  @HostListener("document:keydown", ["$event"])
  onGlobalKeydown(event: KeyboardEvent): void {
    // Zen mode (Option+Z / Alt+Z). Works in any mode and regardless of edit
    // capability — it's a presentation toggle, not a write action. Matches
    // both the physical KeyZ position (US-QWERTY) and the resulting key
    // string, including the macOS dead-key result `Ω` produced by Option+Z
    // on US/UK layouts.
    if (event.altKey && !event.metaKey && !event.ctrlKey && this.isPhysicalKey(event, "KeyZ", "z", "Ω", "ω")) {
      event.preventDefault();
      this.toggleZenMode();
      return;
    }

    // Cmd+E (macOS) / Ctrl+E (other) — toggle edit mode for the current file.
    // Mirrors the pencil button. Edit-gated. Browser default for Cmd+E ("use
    // selection for find" on macOS Safari) is suppressed; the focused web
    // app owns this binding here, matching Obsidian's convention.
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.code === "KeyE") {
      if (!this.capabilities().supports.edits) { return; }
      if (!this.isEditableFile()) { return; }
      if (this.mode !== "file" && this.mode !== "file-edit") { return; }
      event.preventDefault();
      this.togglePencil();
      return;
    }

    // ? — toggle the keyboard-shortcut help overlay. Suppressed when an
    // input or contenteditable has focus (so typing `?` in the editor or
    // the create-file input still inserts the character) and when in
    // edit mode as belt-and-braces. Toggling matches GitHub/Slack/Linear.
    if (event.key === "?") {
      if (this.mode === "file-edit") { return; }
      const target = event.target as HTMLElement | null;
      if (target && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable)) { return; }
      event.preventDefault();
      this.toggleHelp();
      return;
    }
  }

  /**
   * Match a keyboard event against a physical key code (US-QWERTY based,
   * e.g. `KeyZ`) AND a list of resulting `event.key` strings. Letters are
   * compared case-insensitively. Lets handlers stay robust against
   * non-US layouts and macOS Option dead-key results (Option+Z yields
   * `Ω`, etc.).
   */
  private isPhysicalKey(event: KeyboardEvent, code: string, ...keys: string[]): boolean {
    if (event.code === code) { return true; }
    const k = event.key;
    if (!k) { return false; }
    const kl = k.toLowerCase();
    return keys.some((expected) => expected === k || expected.toLowerCase() === kl);
  }

  @HostListener("window:beforeunload", ["$event"])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.saveService.dirty()) {
      event.preventDefault();
      event.returnValue = "";
    }
  }

  /** Route guard hook: called by `canDeactivate` in app.routes. */
  async canDeactivate(): Promise<boolean> {
    if (this.mode !== "file-edit" || !this.saveService.dirty()) { return true; }
    return this.resolveDirtyState();
  }

  /** Returns true if it is safe to exit edit mode, false to stay. */
  private async resolveDirtyState(): Promise<boolean> {
    if (!this.saveService.dirty()) {
      this.saveService.clearConflict();
      return true;
    }
    const choice = await this.dialog.confirm({
      title: "Unsaved changes",
      body: "You have unsaved changes. Save, discard, or cancel?",
      actions: [
        { id: "save", label: "Save", primary: true },
        { id: "discard", label: "Discard" },
        { id: "cancel", label: "Cancel" },
      ],
    });
    if (choice === "save") {
      const outcome = await this.saveService.save(
        this.effectivePath(),
        this.editBuffer(),
      );
      if (outcome === "ok") {
        this.editorRef?.markSaved(this.editBuffer());
        this.markdown = this.editBuffer();
        return true;
      }
      return false;
    }
    if (choice === "discard") {
      this.saveService.markDirty(false);
      this.saveService.clearConflict();
      return true;
    }
    return false;
  }
}
