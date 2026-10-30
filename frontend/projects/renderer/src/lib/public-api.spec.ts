import * as primary from 'grovemd-renderer';
import * as doclang from 'grovemd-renderer/doclang';
import * as editor from 'grovemd-renderer/editor';

/**
 * What each entry point exports at runtime. The primary entry and doclang are
 * the stable API; editor is Grove's and may change. Exports prefixed with ɵ
 * connect the entry points and are not API.
 */
const publicNames = (mod: object) => Object.keys(mod).filter(k => !k.startsWith('ɵ')).sort();

describe('public API', () => {
  it('keeps the primary entry to the component, the resolver defaults and the URL helpers', () => {
    expect(publicNames(primary)).toEqual([
      'DocRendererComponent', 'defaultAssetResolver', 'defaultLinkResolver', 'isSafeUrl',
      'provideDocRenderContext', 'resolveRelative',
    ]);
  });

  it('keeps grovemd-renderer/doclang framework-free', () => {
    expect(publicNames(doclang)).toEqual(['HAS_SCHEME_RE', 'isSafeUrl', 'markdownToDocLang', 'resolveRelative']);
  });

  it('gives Grove\'s editor its own entry', () => {
    expect(publicNames(editor)).toEqual(['DOC_RENDER_CONTEXT', 'DlNodeComponent', 'simplify', 'toDocLang']);
  });
});
