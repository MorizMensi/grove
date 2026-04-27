import type { DocumentEntry } from '@shared/types/documents';
import { FILETYPE_ICONS } from '../constants/file-types';

/**
 * Bootstrap-icons class for a document entry. Directories use a folder
 * icon; files use the dedicated `bi-filetype-<ext>` icon when one is
 * shipped (see `FILETYPE_ICONS`), and fall back to a generic file icon
 * otherwise.
 */
export function iconClass(entry: DocumentEntry): string {
  if (entry.type === 'directory') return 'bi-folder-fill';
  if (entry.extension && FILETYPE_ICONS.has(entry.extension)) {
    return `bi-filetype-${entry.extension}`;
  }
  return 'bi-file-earmark';
}
