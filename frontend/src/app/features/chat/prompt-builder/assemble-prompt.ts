import type { PlacedBlock, Role } from '@shared/types/chat';

/**
 * Assemble the canvas state into the deterministic string sent as the
 * `prompt` field on POST /api/chat/sessions. Spec §"Assembled prompt":
 * role prefix, then each non-empty block body, then the trailing
 * free-form tail, all joined by a single blank line. Only bodies
 * appear — labels, categories, chip metadata never leak into the
 * assembled output.
 *
 * Edge whitespace is trimmed off each contributing piece; internal
 * blank lines are preserved (the free-form splitter has already
 * collapsed runs of blank lines at typing time, so anything left is
 * intentional).
 */
export function assemblePrompt(
  role: Role | null,
  blocks: readonly PlacedBlock[],
  tail: string = '',
): string {
  const parts: string[] = [];
  if (role && role.prefix.trim().length > 0) {
    parts.push(role.prefix.trim());
  }
  for (const block of blocks) {
    const body = block.body.trim();
    if (body.length > 0) parts.push(body);
  }
  const trailingBody = tail.trim();
  if (trailingBody.length > 0) parts.push(trailingBody);
  return parts.join('\n\n');
}
