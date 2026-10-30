import { DlNode } from './dl-node.model';
import { DlDocument, markdownToDocLang, simplify, toDocLang } from './md-to-doclang';

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('simplify', () => {
  it('never mutates its argument', async () => {
    const tree = await toDocLang('Some **bold** and *em* text.\n\n> quote\n\n![i](p.png)\n\n- a\n- b');
    const before = JSON.stringify(tree);
    expect(() => simplify(deepFreeze(tree))).not.toThrow();
    expect(JSON.stringify(tree)).toBe(before);
  });

  it('merges adjacent text and unwraps wrappers into new nodes', () => {
    const tree: DlNode = deepFreeze({ type: 'p', children: [{ text: 'a' }, { text: 'b' }, { children: [{ text: 'c', bold: true }] }] });
    expect(simplify(tree)).toEqual({ type: 'p', children: [{ text: 'ab' }, { text: 'c', bold: true }] });
  });
});

describe('markdownToDocLang', () => {
  it('returns a root for a document of one block', async () => {
    const doc: DlDocument = await markdownToDocLang('# Hi');
    expect(doc).toEqual({ children: [{ type: 'h', level: 1, id: 'hi', children: [{ text: 'Hi' }] }] });
  });

  it('returns a root for a document of several blocks', async () => {
    const doc = await markdownToDocLang('# Hi\n\ntext');
    expect(doc.children.map(c => c.type)).toEqual(['h', 'p']);
  });

  it('returns an empty root for a document with nothing to render', async () => {
    expect(await markdownToDocLang('<div>raw</div>')).toEqual({ children: [] });
  });
  // remark-gfm's autolink transform overflows the stack on these; remark-parse alone does not.
  for (const [name, md] of [['3000 nested list items', '- '.repeat(3000) + 'x'], ['10000 nested quotes', '>'.repeat(10000) + 'x']]) {
    it(`renders ${name} without GFM instead of failing`, async () => {
      const doc = await markdownToDocLang(md);
      expect(JSON.stringify(doc)).toContain('"text":"x"');
    });
  }

  it('keeps GFM for a document that does not overflow', async () => {
    const doc = await markdownToDocLang('- '.repeat(5) + 'x ~~gone~~');
    expect(JSON.stringify(doc)).toContain('"strikethrough":true');
  });
});
