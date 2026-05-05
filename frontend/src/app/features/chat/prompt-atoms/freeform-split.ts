/**
 * Free-form splitter — pure logic shared by the freeform-block atom
 * and the empty-canvas hidden textarea.
 *
 * The free-form contract from design-prompting.md §"Blocks and the
 * canvas":
 *
 *   typing two consecutive newlines (or pasting text containing
 *   them) collapses the run of blank lines and creates a new
 *   free-form block in the canvas immediately below the caret.
 *
 * Concretely: any run of `\n` interleaved with whitespace that
 * spans ≥2 newlines counts as a split point. The run is dropped
 * (it would otherwise show up as awkward leading whitespace at the
 * top of the new block); the text before becomes the *above*
 * block, the text after becomes the *below* block.
 *
 * Returns null when no split is needed.
 */
export interface SplitResult {
  above: string;
  below: string;
}

const SPLIT_RE = /\n[ \t]*\n[\s\n]*/;

export function splitOnDoubleNewline(body: string): SplitResult | null {
  const match = SPLIT_RE.exec(body);
  if (!match || match.index === undefined) return null;
  return {
    above: body.slice(0, match.index),
    below: body.slice(match.index + match[0].length),
  };
}

/**
 * Inverse helper used by the merge-on-backspace flow: glue two
 * free-form bodies back together with a single newline (preserving
 * the user's mental model that they were one paragraph that they
 * just deleted the gap between).
 *
 * Returns the new body and the caret position to put the cursor
 * back at (right after the original `above` text).
 */
export interface MergeResult {
  body: string;
  caretAt: number;
}

export function mergeFreeform(above: string, below: string): MergeResult {
  if (above.length === 0) {
    return { body: below, caretAt: 0 };
  }
  if (below.length === 0) {
    return { body: above, caretAt: above.length };
  }
  /* Glue with a single newline; the user can re-add a paragraph
   * break with another \n if they want. */
  return { body: `${above}\n${below}`, caretAt: above.length };
}
