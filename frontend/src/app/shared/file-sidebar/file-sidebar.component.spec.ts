import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { of, Subject, throwError } from 'rxjs';

import { FileSidebarComponent } from './file-sidebar.component';
import { DocumentService, DocumentEntry } from '../../core/services/document.service';
import { DialogService } from '../confirm-dialog/dialog.service';
import { LiveRegionService } from '../live-region/live-region.service';
import { ShortcutService } from '../../core/shortcuts/shortcut.service';
import { CommandRegistryService } from '../../core/shortcuts/command-registry.service';

describe('FileSidebarComponent', () => {
  const entries: DocumentEntry[] = [
    { name: 'alpha', type: 'file', extension: 'md' },
    { name: 'beta', type: 'directory' },
    { name: 'gamma', type: 'file', extension: 'png' },
  ];

  let fixture: ComponentFixture<FileSidebarComponent>;
  let component: FileSidebarComponent;
  let documentService: jasmine.SpyObj<DocumentService>;
  let dialog: jasmine.SpyObj<DialogService>;

  function setup(opts: {
    currentPath?: string;
    parentPath?: string;
    open?: boolean;
    canEdit?: boolean;
    entries?: DocumentEntry[];
  } = {}) {
    documentService = jasmine.createSpyObj<DocumentService>('DocumentService', [
      'createFile',
      'createDirectory',
      'deleteEntry',
    ]);
    dialog = jasmine.createSpyObj<DialogService>('DialogService', ['confirm']);

    TestBed.configureTestingModule({
      imports: [FileSidebarComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DocumentService, useValue: documentService },
        { provide: DialogService, useValue: dialog },
        { provide: LiveRegionService, useValue: { announce: () => undefined } },
      ],
    });

    // Reset cross-test registry state.
    TestBed.inject(CommandRegistryService).clear();
    fixture = TestBed.createComponent(FileSidebarComponent);
    fixture.componentRef.setInput('entries', opts.entries ?? entries);
    fixture.componentRef.setInput('currentPath', opts.currentPath ?? 'folder/alpha');
    fixture.componentRef.setInput('parentPath', opts.parentPath ?? 'folder');
    fixture.componentRef.setInput('open', opts.open ?? true);
    fixture.componentRef.setInput('canEdit', opts.canEdit ?? true);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  afterEach(() => fixture?.destroy());

  it('renders one row per entry, in order', () => {
    setup();
    const rows = fixture.nativeElement.querySelectorAll('.wiki-sidebar-item') as NodeListOf<HTMLElement>;
    expect(rows.length).toBe(3);
    const names = Array.from(rows).map((r) => r.querySelector('span')?.textContent?.trim());
    expect(names).toEqual(['Alpha', 'Beta', 'Gamma']);
  });

  it('marks exactly the row whose name matches currentPath as active', () => {
    setup({ currentPath: 'folder/alpha' });
    const active = fixture.nativeElement.querySelectorAll('.wiki-sidebar-item--active') as NodeListOf<HTMLElement>;
    expect(active.length).toBe(1);
    expect(active[0].querySelector('span')?.textContent?.trim()).toBe('Alpha');
  });

  it('emits entryActivated when a row is clicked', () => {
    setup();
    const events: DocumentEntry[] = [];
    component.entryActivated.subscribe((e) => events.push(e));
    const rows = fixture.nativeElement.querySelectorAll('.wiki-sidebar-item') as NodeListOf<HTMLElement>;
    rows[1].click();
    expect(events.length).toBe(1);
    expect(events[0].name).toBe('beta');
  });

  it('adds is-collapsed to the host when open=false', () => {
    setup({ open: false });
    expect((fixture.nativeElement as HTMLElement).classList.contains('is-collapsed')).toBeTrue();
  });

  it('omits is-collapsed when open=true', () => {
    setup({ open: true });
    expect((fixture.nativeElement as HTMLElement).classList.contains('is-collapsed')).toBeFalse();
  });

  it('hides the header plus button when canEdit=false', () => {
    setup({ canEdit: false });
    expect(fixture.nativeElement.querySelector('.sidebar-plus')).toBeNull();
  });

  it('clicking the plus button opens the create input', () => {
    setup();
    (fixture.nativeElement.querySelector('.sidebar-plus') as HTMLButtonElement).click();
    fixture.detectChanges();
    const input = fixture.nativeElement.querySelector('.sidebar-create-input') as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.value).toBe('');
  });

  it('submitting a valid file name calls createFile and emits fileCreated with the full path', () => {
    setup({ parentPath: 'folder' });
    const events: { path: string }[] = [];
    component.fileCreated.subscribe((e) => events.push(e));
    documentService.createFile.and.returnValue(of({ mtime: 0 }));

    component.beginCreate('file', 'folder');
    component.onCreateInput('newdoc');
    component.submitCreate();

    expect(documentService.createFile).toHaveBeenCalledWith('folder/newdoc.md');
    expect(events).toEqual([{ path: 'folder/newdoc.md' }]);
    expect(component.creating()).toBeNull();
  });

  it('submitting a valid directory name calls createDirectory and emits directoryCreated', () => {
    setup({ parentPath: 'folder' });
    const events: { path: string }[] = [];
    component.directoryCreated.subscribe((e) => events.push(e));
    documentService.createDirectory.and.returnValue(of({}));

    component.beginCreate('dir', 'folder');
    component.onCreateInput('newfolder');
    component.submitCreate();

    expect(documentService.createDirectory).toHaveBeenCalledWith('folder/newfolder');
    expect(events).toEqual([{ path: 'folder/newfolder' }]);
  });

  it('empty submit shows an inline error and does not call the service', () => {
    setup();
    component.beginCreate('file', 'folder');
    component.onCreateInput('   ');
    component.submitCreate();

    expect(documentService.createFile).not.toHaveBeenCalled();
    expect(component.creating()?.error).toBe('Name required');
  });

  it('rejects names containing slashes or starting with a dot', () => {
    setup();
    component.beginCreate('file', 'folder');
    component.onCreateInput('a/b');
    component.submitCreate();
    expect(component.creating()?.error).toBe('Invalid name');

    component.onCreateInput('.hidden');
    component.submitCreate();
    expect(component.creating()?.error).toBe('Invalid name');

    expect(documentService.createFile).not.toHaveBeenCalled();
  });

  it('maps server "exists" error to a user-friendly message', () => {
    setup();
    documentService.createFile.and.returnValue(
      throwError(() => ({ error: { error: 'exists' } } as { error: { error: string } })),
    );
    component.beginCreate('file', 'folder');
    component.onCreateInput('alpha');
    component.submitCreate();

    expect(component.creating()?.error).toBe('Already exists.');
  });

  it('opening the menu on a file entry shows just the Delete item', () => {
    setup();
    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[0],
    );
    fixture.detectChanges();
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.context-menu-item'),
    ).map((b) => (b as HTMLElement).textContent?.trim());
    expect(labels).toEqual(['Delete']);
  });

  it('opening the menu on a directory shows New file, New folder, Delete', () => {
    setup();
    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[1],
    );
    fixture.detectChanges();
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.context-menu-item'),
    ).map((b) => (b as HTMLElement).textContent?.trim());
    expect(labels).toEqual(['New file', 'New folder', 'Delete']);
  });

  it('opening the menu on the sidebar (blank) shows New file, New folder', () => {
    setup();
    component.openSidebarContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
    );
    fixture.detectChanges();
    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.context-menu-item'),
    ).map((b) => (b as HTMLElement).textContent?.trim());
    expect(labels).toEqual(['New file', 'New folder']);
  });

  it('canEdit=false suppresses the context menu', () => {
    setup({ canEdit: false });
    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[0],
    );
    expect(component.contextMenu()).toBeNull();
  });

  it('selecting Delete confirms then emits entryDeleted with wasCurrent=true for the active entry', async () => {
    setup({ currentPath: 'folder/alpha', parentPath: 'folder' });
    const events: { path: string; wasCurrent: boolean }[] = [];
    component.entryDeleted.subscribe((e) => events.push(e));

    const confirmDone = new Subject<'delete'>();
    dialog.confirm.and.returnValue(confirmDone.toPromise() as Promise<'delete'>);
    documentService.deleteEntry.and.returnValue(of(undefined as void));

    // Open menu on the active row, then activate Delete.
    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[0],
    );
    component.activateContextMenuItem('delete');

    confirmDone.next('delete');
    confirmDone.complete();
    await Promise.resolve();
    await Promise.resolve();

    expect(documentService.deleteEntry).toHaveBeenCalledWith('folder/alpha.md');
    expect(events).toEqual([{ path: 'folder/alpha.md', wasCurrent: true }]);
  });

  it('selecting Delete on a sibling emits wasCurrent=false', async () => {
    setup({ currentPath: 'folder/alpha', parentPath: 'folder' });
    const events: { path: string; wasCurrent: boolean }[] = [];
    component.entryDeleted.subscribe((e) => events.push(e));

    dialog.confirm.and.resolveTo('delete');
    documentService.deleteEntry.and.returnValue(of(undefined as void));

    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[2],
    );
    component.activateContextMenuItem('delete');
    await Promise.resolve();
    await Promise.resolve();

    expect(documentService.deleteEntry).toHaveBeenCalledWith('folder/gamma.png');
    expect(events).toEqual([{ path: 'folder/gamma.png', wasCurrent: false }]);
  });

  it('Cancel in the confirm dialog does not call deleteEntry', async () => {
    setup();
    dialog.confirm.and.resolveTo('cancel');
    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[0],
    );
    component.activateContextMenuItem('delete');
    await Promise.resolve();
    await Promise.resolve();

    expect(documentService.deleteEntry).not.toHaveBeenCalled();
  });

  it('ArrowDown / ArrowUp / Home / End cycle the contextMenuActive index', () => {
    setup();
    // Open the menu on the directory entry so we have three items to cycle through.
    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[1],
    );
    expect(component.contextMenuActive()).toBe(0);

    component.onContextMenuKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(component.contextMenuActive()).toBe(1);
    component.onContextMenuKeydown(new KeyboardEvent('keydown', { key: 'End' }));
    expect(component.contextMenuActive()).toBe(2);
    component.onContextMenuKeydown(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    expect(component.contextMenuActive()).toBe(0); // wrap

    component.onContextMenuKeydown(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(component.contextMenuActive()).toBe(2); // wrap backwards
    component.onContextMenuKeydown(new KeyboardEvent('keydown', { key: 'Home' }));
    expect(component.contextMenuActive()).toBe(0);
  });

  it('Escape closes the context menu', () => {
    setup();
    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[0],
    );
    expect(component.contextMenu()).not.toBeNull();
    component.onContextMenuKeydown(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(component.contextMenu()).toBeNull();
  });

  it('clicking outside the open context menu closes it', () => {
    setup();
    component.openEntryContextMenu(
      new MouseEvent('contextmenu', { clientX: 0, clientY: 0 }),
      entries[0],
    );
    expect(component.contextMenu()).not.toBeNull();

    // Dispatch on a real Element so `event.target.closest()` is defined.
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(component.contextMenu()).toBeNull();
  });

  it('Alt+N opens the create input when canEdit=true', () => {
    setup({ canEdit: true });
    TestBed.inject(ShortcutService).dispatch(
      new KeyboardEvent('keydown', { altKey: true, code: 'KeyN', key: 'n', cancelable: true })
    );
    expect(component.creating()).not.toBeNull();
    expect(component.creating()?.kind).toBe('file');
  });

  it('Alt+N is a no-op when canEdit=false', () => {
    setup({ canEdit: false });
    TestBed.inject(ShortcutService).dispatch(
      new KeyboardEvent('keydown', { altKey: true, code: 'KeyN', key: 'n', cancelable: true })
    );
    expect(component.creating()).toBeNull();
  });

  it('Option+N (macOS dead-key tilde) also opens the create input', () => {
    setup({ canEdit: true });
    TestBed.inject(ShortcutService).dispatch(
      new KeyboardEvent('keydown', { altKey: true, code: 'KeyN', key: '˜', cancelable: true })
    );
    expect(component.creating()).not.toBeNull();
  });
});
