/**
 * Markdown to DocLang Converter (TypeScript)
 *
 * Converts Markdown (CommonMark + GFM) to canonical DocLang JSON.
 * Lossless for all native Markdown features with a DocLang equivalent.
 * HTML nodes are stripped; link/image titles are dropped.
 *
 * See md-to-dl.md for the full specification.
 */

import { DlDocument, DlNode } from './dl-node.model';

export type { DlDocument } from './dl-node.model';
import { isSafeUrl } from './url-safety';
import { assignHeadingIds } from './slug';

// ─── Mdast types (inline — no @types dependency) ────────────

interface MdastNode {
  type: string;
  children?: MdastNode[];
  value?: string;
  depth?: number;
  ordered?: boolean | null;
  lang?: string | null;
  url?: string;
  alt?: string | null;
  title?: string | null;
  align?: (string | null)[];
  checked?: boolean | null;
  spread?: boolean;
}

interface MdastRoot extends MdastNode {
  type: 'root';
  children: MdastNode[];
}

// ─── Core conversion ─────────────────────────────────────────

/**
 * Convert a pre-parsed mdast tree to a canonical DocLang node.
 * This function is sync and has zero dependencies — bring your own parser.
 */
export function convertMdast(root: MdastRoot): DlNode {
  const node = convertNode(root, 0);
  return node ?? { children: [] };
}

/**
 * Parse a Markdown string and convert it to canonical DocLang.
 * Dynamically imports remark so the module loads even without it installed.
 * remark-gfm's autolink transform recurses with the nesting and overflows
 * the stack on deep input (3000 nested `- `) that remark-parse alone
 * survives, so a RangeError retries once without GFM; a second one throws.
 */
export async function toDocLang(markdown: string): Promise<DlNode> {
  const { unified } = await import('unified');
  const { default: remarkParse } = await import('remark-parse');
  const { default: remarkGfm } = await import('remark-gfm');
  const { default: remarkMath } = await import('remark-math');

  const parse = (gfm: boolean): MdastRoot => {
    const processor = unified().use(remarkParse);
    if (gfm) processor.use(remarkGfm);
    return processor.use(remarkMath).parse(markdown) as MdastRoot;
  };
  let tree: MdastRoot;
  try {
    tree = parse(true);
  } catch (e) {
    if (!(e instanceof RangeError)) throw e;
    tree = parse(false);
  }
  return convertMdast(tree);
}

/**
 * The full pipeline `DocRendererComponent` renders: parse, simplify, then
 * give headings their slug ids. Always a root, even for one block.
 * Framework-free.
 */
export async function markdownToDocLang(markdown: string): Promise<DlDocument> {
  const root = await toDocLang(markdown);
  return assignHeadingIds({ children: simplifyChildren(root.children ?? []) });
}

// ─── Node dispatch ───────────────────────────────────────────

function convertNode(node: MdastNode, depth: number): DlNode | null {
  switch (node.type) {
    // Block nodes
    case 'root':
      return { children: convertChildren(node.children ?? [], depth + 1) };

    case 'heading':
      return {
        type: 'h',
        level: node.depth ?? 1,
        children: convertChildren(node.children ?? [], depth + 1),
      };

    case 'paragraph':
      return {
        type: 'p',
        children: convertChildren(node.children ?? [], depth + 1),
      };

    case 'blockquote':
      return {
        type: 'quote',
        children: convertChildren(node.children ?? [], depth + 1),
      };

    case 'code':
      return codeBlock(node);

    case 'list':
      return listNode(node, depth);

    case 'listItem':
      return listItemNode(node, depth);

    case 'table':
      return tableNode(node, depth);

    case 'tableRow':
      return {
        type: 'tr',
        children: convertChildren(node.children ?? [], depth + 1),
      };

    case 'tableCell':
      return tableCellNode(node, depth);

    case 'thematicBreak':
      return { type: 'hr' };

    case 'image':
      return imageNode(node);

    // Inline nodes
    case 'text':
      return { text: node.value ?? '' };

    case 'emphasis':
      return {
        italic: true,
        children: convertChildren(node.children ?? [], depth + 1),
      };

    case 'strong':
      return {
        bold: true,
        children: convertChildren(node.children ?? [], depth + 1),
      };

    case 'delete':
      return {
        strikethrough: true,
        children: convertChildren(node.children ?? [], depth + 1),
      };

    case 'inlineCode':
      return { text: node.value ?? '', code: true };

    case 'link':
      return linkNode(node, depth);

    case 'break':
      return { text: '\n' };

    // Soft break → space (CommonMark default)
    case 'softBreak':
      return { text: ' ' };

    // Math
    case 'math':
      return { type: 'math', text: node.value ?? '', displayMode: true };

    case 'inlineMath':
      return { type: 'math', text: node.value ?? '', displayMode: false };

    // HTML — stripped
    case 'html':
      return null;

    default:
      return null;
  }
}

// ─── Block helpers ───────────────────────────────────────────

function codeBlock(node: MdastNode): DlNode {
  const result: DlNode = {
    type: 'pre',
    children: [{ text: node.value ?? '' }],
  };
  if (node.lang) result.language = node.lang;
  return result;
}

function listNode(node: MdastNode, depth: number): DlNode {
  const result: DlNode = {
    type: 'list',
    children: convertChildren(node.children ?? [], depth + 1),
  };
  if (node.ordered) result.ordered = true;
  return result;
}

function listItemNode(node: MdastNode, depth: number): DlNode {
  const children = convertChildren(node.children ?? [], depth + 1);
  // Tight list: unwrap single paragraph
  if (children.length === 1 && children[0].type === 'p') {
    return { type: 'li', children: children[0].children ?? [] };
  }
  return { type: 'li', children };
}

function tableNode(node: MdastNode, depth: number): DlNode {
  const alignments = node.align ?? [];
  const rows = (node.children ?? []).map((row, rowIndex) => {
    const cells = (row.children ?? []).map((cell, colIndex) => {
      return convertTableCell(cell, rowIndex === 0, alignments[colIndex], depth + 2);
    });
    return { type: 'tr' as const, children: cells };
  });
  return { type: 'table', children: rows };
}

function convertTableCell(
  cell: MdastNode,
  isHeader: boolean,
  alignment: string | null | undefined,
  depth: number,
): DlNode {
  const result: DlNode = {
    type: 'td',
    children: convertChildren(cell.children ?? [], depth + 1),
  };
  if (isHeader) result.header = true;
  if (alignment && alignment !== 'left') {
    result.align = alignment as DlNode['align'];
  }
  return result;
}

function tableCellNode(node: MdastNode, depth: number): DlNode {
  // Standalone tableCell without parent context — no header/align info
  return {
    type: 'td',
    children: convertChildren(node.children ?? [], depth + 1),
  };
}

function imageNode(node: MdastNode): DlNode | null {
  const src = node.url ?? '';
  if (!isSafeUrl(src)) return null;
  const result: DlNode = { type: 'img', src };
  if (node.alt) result.alt = node.alt;
  return result;
}

function linkNode(node: MdastNode, depth: number): DlNode | null {
  const url = node.url ?? '';
  if (!isSafeUrl(url)) {
    // Unsafe link — emit children as plain inline content
    const children = convertChildren(node.children ?? [], depth + 1);
    return children.length === 1 ? children[0] : { children };
  }
  const children = convertChildren(node.children ?? [], depth + 1);
  // Simple text-only link: flatten to single node
  if (children.length === 1 && children[0].text !== undefined && !hasFormatting(children[0])) {
    return { text: children[0].text, link: url };
  }
  return { link: url, children };
}

// ─── Inline helpers ──────────────────────────────────────────

function hasFormatting(node: DlNode): boolean {
  return !!(node.bold || node.italic || node.strikethrough || node.code || node.children);
}

function convertChildren(nodes: MdastNode[], depth: number): DlNode[] {
  if (depth >= MAX_DEPTH) return flatten(nodes);
  const result: DlNode[] = [];
  for (const child of nodes) {
    const converted = convertNode(child, depth);
    if (converted !== null) result.push(converted);
  }
  return result;
}

// ─── Nesting cap ─────────────────────────────────────────────

/**
 * Deepest level the converter nests. Past it, every recursive step that
 * follows (simplify, heading ids, the recursive component) would grow with
 * the document: 3 KB of `>` overflowed the stack.
 */
export const MAX_DEPTH = 32;

const CONTAINERS = new Set(['root', 'blockquote', 'list', 'listItem', 'table', 'tableRow', 'footnoteDefinition']);
const PHRASING = new Set([
  'text', 'inlineCode', 'emphasis', 'strong', 'delete', 'link', 'linkReference', 'break', 'inlineMath',
]);

/** Containers give up their nesting; everything else becomes a plain block (or text). Iterative. */
function flatten(nodes: MdastNode[]): DlNode[] {
  const result: DlNode[] = [];
  const stack = [...nodes].reverse();
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (CONTAINERS.has(node.type)) {
      stack.push(...[...(node.children ?? [])].reverse());
      continue;
    }
    const flat = flatNode(node);
    if (flat !== null) result.push(flat);
  }
  return result;
}

function flatNode(node: MdastNode): DlNode | null {
  switch (node.type) {
    case 'code':
    case 'math':
    case 'inlineMath':
    case 'thematicBreak':
    case 'image':
    case 'html':
      return convertNode(node, MAX_DEPTH);
    default: {
      const text = textOf(node);
      if (!text) return null;
      return PHRASING.has(node.type) ? { text } : { type: 'p', children: [{ text }] };
    }
  }
}

function textOf(node: MdastNode): string {
  const parts: string[] = [];
  const stack = [node];
  while (stack.length > 0) {
    const n = stack.pop()!;
    if (n.type === 'html') continue;
    if (n.value !== undefined) parts.push(n.value);
    if (n.children) stack.push(...[...n.children].reverse());
  }
  return parts.join('');
}

// ─── Post-processing simplification ─────────────────────────

/**
 * Simplify a DocLang tree by merging adjacent text nodes,
 * unwrapping single-child wrappers, and removing empty nodes.
 * Returns a new tree; the argument is never modified.
 */
export function simplify(node: DlNode): DlNode {
  if (!node.children) return node;
  const children = simplifyChildren(node.children);

  // Flatten formatting wrapper with single text child:
  // { bold: true, children: [{ text: "x" }] } → { text: "x", bold: true }
  if (
    children.length === 1
    && !node.type && !node.text && !node.link
    && isFormattingOnly(node)
    && children[0].text !== undefined
    && !children[0].children
  ) {
    const child = children[0];
    const merged: DlNode = { text: child.text };
    if (node.bold || child.bold) merged.bold = true;
    if (node.italic || child.italic) merged.italic = true;
    if (node.strikethrough || child.strikethrough) merged.strikethrough = true;
    if (node.code || child.code) merged.code = true;
    if (child.link) merged.link = child.link;
    return merged;
  }

  // Unwrap paragraph with single block-type child (e.g., <p><img></p>)
  if (node.type === 'p' && children.length === 1 && children[0].type) {
    return children[0];
  }

  // Unwrap single-child wrapper (only if node has no own properties)
  if (
    children.length === 1
    && !node.type && !node.text
    && !node.bold && !node.italic && !node.strikethrough && !node.code
    && !node.link
  ) {
    return children[0];
  }
  return { ...node, children };
}

function simplifyChildren(children: DlNode[]): DlNode[] {
  return mergeAdjacentText(children.map(simplify).filter(isNonEmpty));
}

function isFormattingOnly(node: DlNode): boolean {
  return !!(node.bold || node.italic || node.strikethrough || node.code);
}

function isNonEmpty(node: DlNode): boolean {
  if (node.text !== undefined) return true;
  if (node.type) return true;
  if (node.children && node.children.length > 0) return true;
  return false;
}

function mergeAdjacentText(children: DlNode[]): DlNode[] {
  const result: DlNode[] = [];
  for (const node of children) {
    const prev = result[result.length - 1];
    if (
      prev
      && prev.text !== undefined && node.text !== undefined
      && !prev.type && !node.type
      && !prev.children && !node.children
      && sameStyle(prev, node)
    ) {
      result[result.length - 1] = { ...prev, text: prev.text + node.text };
    } else {
      result.push(node);
    }
  }
  return result;
}

function sameStyle(a: DlNode, b: DlNode): boolean {
  return (
    !!a.bold === !!b.bold
    && !!a.italic === !!b.italic
    && !!a.strikethrough === !!b.strikethrough
    && !!a.code === !!b.code
    && (a.link ?? '') === (b.link ?? '')
  );
}
