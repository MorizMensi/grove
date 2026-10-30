import { isSafeUrl } from './url-safety';

describe('isSafeUrl', () => {
  const safe = [
    'https://example.com/a', 'http://example.com', 'mailto:a@example.com', 'HTTPS://EXAMPLE.COM',
    '/docs/a.md', 'a/b.md', './a', '../x.png', '#frag', '?q=1', 'a b.md',
  ];
  const unsafe = [
    'javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', 'blob:https://e.com/x',
    '//evil.example/a', '///evil.example/a', '/\\evil.example/b', '\\\\evil', '\\evil', '\\/evil',
    '/\t/evil.example/c', '/\n/evil.example/d', '\t//evil.example', '  //evil.example',
    'java\tscript:alert(1)', 'java\nscript:alert(1)', '', '   ', '\u0000x',
  ];

  for (const url of safe) it(`accepts ${JSON.stringify(url)}`, () => expect(isSafeUrl(url)).toBeTrue());
  for (const url of unsafe) it(`refuses ${JSON.stringify(url)}`, () => expect(isSafeUrl(url)).toBeFalse());
});
