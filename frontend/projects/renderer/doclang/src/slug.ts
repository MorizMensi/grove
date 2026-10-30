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

export class SlugTracker {
  private readonly seen = new Map<string, number>();

  track(node: DlNode): string | null {
    const slug = headingSlug(node);
    if (!slug) return null;

    const count = this.seen.get(slug) ?? 0;
    this.seen.set(slug, count + 1);

    return count === 0 ? slug : `${slug}-${count}`;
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
