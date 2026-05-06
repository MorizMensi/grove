import { sanitizePreviewMarkdown } from './sanitize-preview-markdown';

describe('sanitizePreviewMarkdown', () => {
  it('passes through markdown with no images unchanged', () => {
    const md = '# Heading\n\n`inline code` and a [link](/somewhere).';
    expect(sanitizePreviewMarkdown(md)).toBe(md);
  });

  it('preserves images that point at _content/', () => {
    const md = '![diagram](_content/diagrams/architecture.svg)';
    expect(sanitizePreviewMarkdown(md)).toBe(md);
  });

  it('preserves images with leading slash _content/', () => {
    const md = '![ok](/_content/screenshots/ui.png)';
    expect(sanitizePreviewMarkdown(md)).toBe(md);
  });

  it('preserves images with leading ./_content/', () => {
    const md = '![ok](./_content/files/shot.png)';
    expect(sanitizePreviewMarkdown(md)).toBe(md);
  });

  it('strips https external image, keeping alt as fallback text', () => {
    const md = '![evil](https://evil.example.com/img.png)';
    expect(sanitizePreviewMarkdown(md)).toBe('evil');
  });

  it('strips http external image', () => {
    const md = '![pic](http://example.com/pic.png)';
    expect(sanitizePreviewMarkdown(md)).toBe('pic');
  });

  it('strips data: URI images', () => {
    const md =
      '![bad](data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg==)';
    expect(sanitizePreviewMarkdown(md)).toBe('bad');
  });

  it('strips relative paths that do not point at _content/', () => {
    const md = '![local](images/local.png)';
    expect(sanitizePreviewMarkdown(md)).toBe('local');
  });

  it('drops alt-less external images entirely', () => {
    const md = '![](https://example.com/x.png)';
    expect(sanitizePreviewMarkdown(md)).toBe('');
  });

  it('preserves _content/ images alongside stripped externals', () => {
    const md = 'See ![ok](_content/a.png) and ![bad](https://x.com/b.png).';
    expect(sanitizePreviewMarkdown(md)).toBe(
      'See ![ok](_content/a.png) and bad.',
    );
  });

  it('strips image titles too on stripped externals', () => {
    const md = '![alt](https://example.com/x.png "title")';
    expect(sanitizePreviewMarkdown(md)).toBe('alt');
  });

  it('does not strip ordinary links even if external', () => {
    const md = 'Read [the report](https://example.com/report) for context.';
    expect(sanitizePreviewMarkdown(md)).toBe(md);
  });

  it('handles whitespace inside the image URL parens', () => {
    const md = '![alt]( https://example.com/x.png )';
    expect(sanitizePreviewMarkdown(md)).toBe('alt');
  });

  it('handles multi-line markdown with mixed images', () => {
    const md = [
      '# Sample',
      '',
      '![ok](_content/a.png)',
      '',
      '![bad](https://example.com/b.png)',
      '',
      'Done.',
    ].join('\n');
    const expected = [
      '# Sample',
      '',
      '![ok](_content/a.png)',
      '',
      'bad',
      '',
      'Done.',
    ].join('\n');
    expect(sanitizePreviewMarkdown(md)).toBe(expected);
  });

  it('returns empty string unchanged', () => {
    expect(sanitizePreviewMarkdown('')).toBe('');
  });
});
