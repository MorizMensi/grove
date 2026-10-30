/**
 * DocLang Normalizer (TypeScript)
 *
 * Converts an Extended DocLang value (string, array, or object with
 * shorthand children) into canonical DocLang form.
 *
 * See doc-lang-extension.md for the full specification.
 */

import { DlNode } from 'grovemd-renderer/doclang';
import { ɵMAX_DEPTH as MAX_DEPTH } from 'grovemd-renderer/doclang';

/**
 * An extended DocLang node: the `children` array may contain strings
 * or nested arrays in addition to full node objects.
 */
export interface DlNodeExtended extends Omit<DlNode, 'children'> {
  children?: DlExtendedValue[];
}

/**
 * Any value that can appear where a DocLang node is expected in
 * extended form: a bare string, a bare array, or a full/partial node object.
 */
export type DlExtendedValue = string | DlExtendedValue[] | DlNodeExtended;

/**
 * Normalize an Extended DocLang value into canonical form.
 *
 * - String → `{ text: <string> }`
 * - Array  → `{ children: [normalize(each element)] }`
 * - Object → shallow copy with `children` recursively normalized
 *
 * The result is always a `DlNode` (an object). The function is
 * idempotent: normalizing an already-canonical document returns
 * an identical structure.
 *
 * @param value - Extended DocLang value (string, array, or node object)
 * @returns Canonical DocLang node
 * @throws Error if value is not a string, array, or non-null object
 */
export function normalize(value: DlExtendedValue, depth = 0): DlNode {
  if (typeof value === 'string') {
    return { text: value };
  }

  if (Array.isArray(value)) {
    return { children: normalizeChildren(value, depth + 1) };
  }

  if (typeof value === 'object' && value !== null) {
    const { children, ...rest } = value as DlNodeExtended;
    const result: DlNode = { ...rest };
    if (Array.isArray(children)) {
      result.children = normalizeChildren(children, depth + 1);
    }
    return result;
  }

  throw new Error(
    `Invalid DocLang value: expected string, array, or object, got ${typeof value}`
  );
}

/**
 * Past MAX_DEPTH the tree is flattened, so the recursive component that
 * renders it stays shallow: about 120 nested blockquotes overflowed change
 * detection.
 */
function normalizeChildren(values: DlExtendedValue[], depth: number): DlNode[] {
  return depth >= MAX_DEPTH ? flattenDl(values) : values.map(v => normalize(v, depth));
}

const DL_CONTAINERS = new Set(['quote', 'list', 'li', 'table', 'tr', 'td']);

/** Containers and untyped wrappers give up their nesting; other blocks keep their type with plain text. Iterative. */
function flattenDl(values: DlExtendedValue[]): DlNode[] {
  const result: DlNode[] = [];
  const stack = [...values].reverse();
  while (stack.length > 0) {
    const value = stack.pop()!;
    if (typeof value === 'string') {
      result.push({ text: value });
    } else if (Array.isArray(value)) {
      stack.push(...[...value].reverse());
    } else if (typeof value === 'object' && value !== null) {
      const { children, ...rest } = value;
      if (!Array.isArray(children)) {
        result.push({ ...rest });
      } else if (!rest.type || DL_CONTAINERS.has(rest.type)) {
        if (rest.text) result.push({ text: rest.text });
        stack.push(...[...children].reverse());
      } else {
        result.push({ ...rest, children: [{ text: textOf(value) }] });
      }
    }
  }
  return result;
}

function textOf(value: DlExtendedValue): string {
  const parts: string[] = [];
  const stack: DlExtendedValue[] = [value];
  while (stack.length > 0) {
    const v = stack.pop()!;
    if (typeof v === 'string') parts.push(v);
    else if (Array.isArray(v)) stack.push(...[...v].reverse());
    else if (typeof v === 'object' && v !== null) {
      if (v.text) parts.push(v.text);
      if (Array.isArray(v.children)) stack.push(...[...v.children].reverse());
    }
  }
  return parts.join('');
}
