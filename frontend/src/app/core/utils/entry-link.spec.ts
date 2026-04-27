import { entryQueryParams, routeForFilePath } from './entry-link';
import type { DocumentEntry } from '@shared/types/documents';

describe('entryQueryParams', () => {
  it('returns null for directories', () => {
    const entry: DocumentEntry = { name: 'folder', type: 'directory' };
    expect(entryQueryParams(entry)).toBeNull();
  });

  it('returns null for markdown files', () => {
    const entry: DocumentEntry = { name: 'note', type: 'file', extension: 'md' };
    expect(entryQueryParams(entry)).toBeNull();
  });

  it('returns null for files with no extension', () => {
    const entry: DocumentEntry = { name: 'README', type: 'file' };
    expect(entryQueryParams(entry)).toBeNull();
  });

  it('returns the extension param for non-markdown files', () => {
    const entry: DocumentEntry = { name: 'pic', type: 'file', extension: 'png' };
    expect(entryQueryParams(entry)).toEqual({ extension: 'png' });
  });
});

describe('routeForFilePath', () => {
  it('routes a markdown file at the root to a stem-only URL with no query params', () => {
    expect(routeForFilePath('sth.md')).toEqual({ url: '/sth', queryParams: null });
  });

  it('routes a markdown file inside a folder to /folder/stem', () => {
    expect(routeForFilePath('folder/sth.md')).toEqual({
      url: '/folder/sth',
      queryParams: null,
    });
  });

  it('routes a deeply nested markdown file', () => {
    expect(routeForFilePath('a/b/c/note.md')).toEqual({
      url: '/a/b/c/note',
      queryParams: null,
    });
  });

  it('encodes a non-markdown extension as an extension query param', () => {
    expect(routeForFilePath('folder/pic.png')).toEqual({
      url: '/folder/pic',
      queryParams: { extension: 'png' },
    });
  });

  it('encodes svg/html/pdf as extension query params', () => {
    expect(routeForFilePath('logo.svg').queryParams).toEqual({ extension: 'svg' });
    expect(routeForFilePath('page.html').queryParams).toEqual({ extension: 'html' });
    expect(routeForFilePath('paper.pdf').queryParams).toEqual({ extension: 'pdf' });
  });

  it('keeps interior dots in the stem (a.b.md → /a.b)', () => {
    expect(routeForFilePath('folder/a.b.md')).toEqual({
      url: '/folder/a.b',
      queryParams: null,
    });
  });

  it('treats a file with no extension as routable by name with no query param', () => {
    expect(routeForFilePath('folder/README')).toEqual({
      url: '/folder/README',
      queryParams: null,
    });
  });

  it('treats a leading-dot leaf (.md) as a file with no stem-extension split', () => {
    // Defensive: submitCreate rejects names starting with `.`, but a robust
    // util should not throw or split a leading-dot leaf into an empty stem.
    expect(routeForFilePath('.md')).toEqual({ url: '/.md', queryParams: null });
  });
});
