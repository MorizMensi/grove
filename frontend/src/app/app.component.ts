import { Component, DestroyRef, OnInit, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { LiveRegionComponent } from './shared/live-region/live-region.component';
import { ShortcutService } from './core/shortcuts/shortcut.service';
import { CommandRegistryService } from './core/shortcuts/command-registry.service';
import { CommandPaletteComponent } from './shared/command-palette/command-palette.component';
import { CommandPaletteService } from './shared/command-palette/command-palette.service';
import { ShortcutCaptureModalComponent } from './shared/shortcut-capture/shortcut-capture-modal.component';
import { READONLY_COMMANDS } from './core/shortcuts/default-commands';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterOutlet,
    LiveRegionComponent,
    CommandPaletteComponent,
    ShortcutCaptureModalComponent,
  ],
  template: `
    <router-outlet />
    <app-live-region />
    <app-command-palette />
    <grove-shortcut-capture-modal />
  `,
  styles: [':host { display: block; }'],
})
export class AppComponent implements OnInit {
  private readonly shortcuts = inject(ShortcutService);
  private readonly registry = inject(CommandRegistryService);
  private readonly palette = inject(CommandPaletteService);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.registry.register([
      {
        id: 'palette.open',
        title: 'Open command palette',
        description: 'Search and run any command',
        category: 'View',
        scopes: ['global'],
        // `Mod+K` resolves to Cmd+K on macOS and Ctrl+K elsewhere.
        defaultBinding: 'Mod+K',
        run: () => this.palette.toggle(),
      },
      ...READONLY_COMMANDS,
    ]);

    const detach = this.shortcuts.attachGlobalListener();
    this.destroyRef.onDestroy(() => {
      detach();
      this.registry.unregister([
        'palette.open',
        ...READONLY_COMMANDS.map((c) => c.id),
      ]);
    });
  }
}
