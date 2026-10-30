/**
 * URL safety primitives used both when converting markdown to DocLang and
 * when rendering DocLang nodes. The rule is: allow URLs with an http(s) or
 * mailto: scheme, and scheme-less URLs that stay on the page's own origin;
 * reject anything else (javascript:, data:, vbscript:, file:, control
 * characters, //host and its backslash forms, etc.).
 */

export const ALLOWED_SCHEME_RE = /^(https?:\/\/|mailto:)/i;
export const HAS_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
export const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

/** Browsers drop TAB, CR and LF anywhere in a URL before parsing it. */
const STRIPPED_RE = /[\t\n\r]/g;
/** `//host`, `/\host`, `\\host` and `\/host` all name another host; so may any leading backslash. */
const OTHER_HOST_RE = /^([\\/]{2}|\\)/;
/**
 * A fixed base for the same-origin test. A relative URL keeps whatever
 * origin it is resolved against, so any origin gives the same answer, and
 * this one works where there is no `location` (Node).
 */
const BASE = 'https://grovemd.invalid';

export function isSafeUrl(url: string): boolean {
  const cleaned = url.replace(STRIPPED_RE, '').trim();
  if (!cleaned || CONTROL_CHAR_RE.test(cleaned)) return false;
  if (HAS_SCHEME_RE.test(cleaned)) return ALLOWED_SCHEME_RE.test(cleaned);
  if (OTHER_HOST_RE.test(cleaned)) return false;
  try {
    return new URL(cleaned, BASE).origin === BASE;
  } catch {
    return false;
  }
}
