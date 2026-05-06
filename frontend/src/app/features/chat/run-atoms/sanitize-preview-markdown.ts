/**
 * Strip image references whose URLs don't point at Grove's `_content/`
 * static mount. Spec §"The modal" / §Security:
 *
 *   "External URLs are stripped — previews can't load off-origin
 *    assets, matching the existing iframe-sandbox posture for HTML
 *    previews."
 *
 * Doclang's existing `isSafeUrl` allows http(s) + mailto, which is
 * fine for prose links inside previews but too permissive for
 * preview *images* (which would silently fetch from the network).
 * This helper runs before md-node parses the markdown so the
 * doclang pipeline never sees an off-origin image URL at all.
 *
 * Links are deliberately left alone — clicking a link is an
 * explicit user action and the existing isSafeUrl guard handles
 * malicious schemes. Only the implicit "browser fetches this URL
 * to render an image" pattern is the off-origin concern.
 */

const IMAGE_RE = /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g;

function isAllowedPreviewImage(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed.length === 0) return false;
  return (
    trimmed.startsWith('_content/') ||
    trimmed.startsWith('/_content/') ||
    trimmed.startsWith('./_content/')
  );
}

export function sanitizePreviewMarkdown(markdown: string): string {
  if (!markdown) return markdown;
  return markdown.replace(IMAGE_RE, (match, alt: string, url: string) => {
    if (isAllowedPreviewImage(url)) return match;
    /* Strip the image syntax, keep the alt text so the reader still
     * sees what was there. Renders as plain text in the doclang
     * pipeline. */
    return alt.length > 0 ? alt : '';
  });
}
