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
