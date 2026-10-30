import { markdownToDocLang } from './md-to-doclang';

async function ids(md: string): Promise<string[]> {
  const doc = await markdownToDocLang(md);
  return doc.children.filter(c => c.type === 'h').map(c => c.id ?? '');
}

describe('heading ids', () => {
  it('keeps GitHub-style slugs and suffixes for repeats', async () => {
    expect(await ids('# Hello World\n\n## Hello World')).toEqual(['hello-world', 'hello-world-1']);
  });

  it('never repeats an id, even when a heading spells a suffix itself', async () => {
    expect(await ids('# a\n\n# a\n\n# a-1')).toEqual(['a', 'a-1', 'a-1-1']);
    expect(await ids('# a-1\n\n# a\n\n# a')).toEqual(['a-1', 'a', 'a-2']);
  });

  it('keeps clear of the ids Mermaid scopes its CSS to', async () => {
    expect(await ids('# Mermaid 0\n\n# mermaid-svg')).toEqual(['mermaid-0-heading', 'mermaid-svg-heading']);
  });
});
