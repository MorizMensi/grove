import { DlNode } from './dl-node.model';
import { simplify, toDocLang } from './md-to-doclang';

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
