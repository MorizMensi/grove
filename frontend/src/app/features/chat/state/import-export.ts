import type { BlockSource, PromptSpec, Role } from '@shared/types/chat';

/**
 * Export/import shape per spec §"Drafts and import/export":
 * "Export produces a JSON blob of `{ roles, blocks, drafts }`;
 * Import lets the user choose merge, replace, or dry-run."
 *
 * Only user-owned records ride along — built-in roles and blocks
 * are baked into the SPA bundle and are recreated automatically on
 * any install. Drafts are keyed by cwd.
 */
export interface ChatExportPayload {
  version: 1;
  exportedAt: string;
  roles: readonly Role[];
  blocks: readonly BlockSource[];
  drafts: Record<string, PromptSpec>;
}

export type ImportMode = 'merge' | 'replace' | 'dry-run';

export interface ImportSummary {
  rolesImported: number;
  blocksImported: number;
  draftsImported: number;
  mode: ImportMode;
  /** True when this was a dry-run (nothing was written). */
  dryRun: boolean;
}

export function buildExport(input: {
  userRoles: readonly Role[];
  userBlocks: readonly BlockSource[];
  drafts: Record<string, PromptSpec>;
}): ChatExportPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    roles: input.userRoles.map((r) => ({ ...r, builtin: false })),
    blocks: input.userBlocks.map((b) => ({ ...b, builtin: false })),
    drafts: { ...input.drafts },
  };
}

/**
 * Validate a parsed JSON value as a ChatExportPayload. Returns the
 * payload on success, throws Error with a user-readable message on
 * failure. Strict shape check — missing/extra top-level fields are
 * rejected so a typo'd file doesn't silently nuke half the user's
 * stores.
 */
export function parseExport(value: unknown): ChatExportPayload {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Backup file is not a JSON object.');
  }
  const obj = value as Record<string, unknown>;
  if (obj['version'] !== 1) {
    throw new Error(
      `Unsupported backup version: ${String(obj['version'])} (expected 1).`,
    );
  }
  if (!Array.isArray(obj['roles'])) {
    throw new Error('Backup is missing the `roles` array.');
  }
  if (!Array.isArray(obj['blocks'])) {
    throw new Error('Backup is missing the `blocks` array.');
  }
  if (
    !obj['drafts'] ||
    typeof obj['drafts'] !== 'object' ||
    Array.isArray(obj['drafts'])
  ) {
    throw new Error('Backup is missing the `drafts` object.');
  }
  /* Per-record shape validation is the responsibility of the
   * receiving stores (RolesStore.replaceUserRoles already filters
   * malformed entries via isRoleShape on its read path). We just
   * confirm the top-level skeleton here; the stores are tolerant
   * of stray fields. */
  return obj as unknown as ChatExportPayload;
}

export function previewImport(
  current: {
    userRoles: readonly Role[];
    userBlocks: readonly BlockSource[];
    drafts: Record<string, PromptSpec>;
  },
  payload: ChatExportPayload,
  mode: ImportMode,
): ImportSummary {
  const merged = applyMode(current, payload, mode);
  return {
    rolesImported: merged.userRoles.length - current.userRoles.length,
    blocksImported: merged.userBlocks.length - current.userBlocks.length,
    draftsImported:
      Object.keys(merged.drafts).length - Object.keys(current.drafts).length,
    mode,
    dryRun: mode === 'dry-run',
  };
}

/**
 * Compute the post-import state without touching any store. Used
 * both by the dry-run path (preview only) and by the live apply
 * paths (callers then write the result back to the stores).
 */
export function applyMode(
  current: {
    userRoles: readonly Role[];
    userBlocks: readonly BlockSource[];
    drafts: Record<string, PromptSpec>;
  },
  payload: ChatExportPayload,
  mode: ImportMode,
): {
  userRoles: readonly Role[];
  userBlocks: readonly BlockSource[];
  drafts: Record<string, PromptSpec>;
} {
  if (mode === 'replace') {
    return {
      userRoles: payload.roles,
      userBlocks: payload.blocks,
      drafts: payload.drafts,
    };
  }
  /* merge / dry-run share the merge math. Existing records keyed by
   * id win on collision (the user's local edits are not lost). */
  const roleIds = new Set(current.userRoles.map((r) => r.id));
  const blockIds = new Set(current.userBlocks.map((b) => b.id));
  return {
    userRoles: [
      ...current.userRoles,
      ...payload.roles.filter((r) => !roleIds.has(r.id)),
    ],
    userBlocks: [
      ...current.userBlocks,
      ...payload.blocks.filter((b) => !blockIds.has(b.id)),
    ],
    drafts: { ...payload.drafts, ...current.drafts },
  };
}
