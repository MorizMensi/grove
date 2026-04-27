import type { DocumentEntry } from '@shared/types/documents';

/**
 * Query-string params for a `routerLink` to a document entry. Returns
 * `null` when the entry is a directory or a markdown file (those route
 * to a clean `/path` URL with no `extension` query param). Non-markdown
 * files include `?extension=<ext>` so the shell can resolve the disk
 * filename without a directory listing round-trip.
 */
export function entryQueryParams(
  entry: DocumentEntry,
): Record<string, string> | null {
  if (
    entry.type === 'directory' ||
    !entry.extension ||
    entry.extension === 'md'
  ) {
    return null;
  }
  return { extension: entry.extension };
}

/**
 * Translates a disk-relative file path (e.g. `"folder/sth.md"`) into the
 * canonical SPA route + query params. Markdown files route to a
 * stem-only URL with no extension param (`/folder/sth`); other files
 * encode the extension as `?extension=<ext>` (`/folder/pic?extension=png`).
 *
 * Mirrors the convention used by `entryQueryParams` so a freshly-created
 * file routes the same way it would when clicked from the sidebar.
 */
export function routeForFilePath(diskPath: string): {
  url: string;
  queryParams: Record<string, string> | null;
} {
  const slash = diskPath.lastIndexOf('/');
  const dir = slash === -1 ? '' : diskPath.slice(0, slash);
  const leaf = slash === -1 ? diskPath : diskPath.slice(slash + 1);
  // dot > 0 leaves leading-dot leaves (".md", ".env") intact rather than
  // splitting them into an empty stem; dot < length-1 ignores trailing
  // dots so `"file."` doesn't get a phantom empty extension.
  const dot = leaf.lastIndexOf('.');
  const hasExt = dot > 0 && dot < leaf.length - 1;
  const stem = hasExt ? leaf.slice(0, dot) : leaf;
  const extension = hasExt ? leaf.slice(dot + 1) : '';
  const url = dir ? `/${dir}/${stem}` : `/${stem}`;
  const queryParams = extension && extension !== 'md' ? { extension } : null;
  return { url, queryParams };
}
