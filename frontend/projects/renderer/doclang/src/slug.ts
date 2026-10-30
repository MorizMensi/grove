import { DlNode } from './dl-node.model';

export function extractText(node: DlNode): string {
  const parts: string[] = [];
  if (node.text) parts.push(node.text);
  if (node.children) {
    for (const child of node.children) {
      parts.push(extractText(child));
    }
  }
  return parts.join('');
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function headingSlug(node: DlNode): string {
  return slugify(extractText(node));
}

/** Mermaid scopes each diagram's CSS to `#mermaid-<n>`: a heading must never take such an id. */
const MERMAID_PREFIX = 'mermaid-';

export class SlugTracker {
  private readonly used = new Set<string>();
  private readonly next = new Map<string, number>();

  /** A slug no earlier heading has: `a`, `a-1`, `a-2`…, skipping any a heading already spelled. */
  track(node: DlNode): string | null {
    let slug = headingSlug(node);
    if (!slug) return null;
    if (slug.startsWith(MERMAID_PREFIX)) slug += '-heading';

    let id = slug;
    let n = this.next.get(slug) ?? 1;
    while (this.used.has(id)) id = `${slug}-${n++}`;
    this.next.set(slug, n);
    this.used.add(id);
    return id;
  }
}

/** A copy of the tree with every heading's slug id set, in document order. */
export function assignHeadingIds<T extends { children?: DlNode[] }>(root: T): T {
  const tracker = new SlugTracker();
  return withIds(root, tracker);
}

function withIds<T extends DlNode>(node: T, tracker: SlugTracker): T {
  const id = node.type === 'h' ? tracker.track(node) : null;
  const children = node.children?.map(child => withIds(child, tracker));
  const result = id ? { ...node, id } : { ...node };
  if (children) result.children = children;
  return result;
}
