/**
 * Cwd allowlist for the chat surface.
 *
 * Mirrors `server/path-sandbox.ts#ensureInside`: every check runs
 * `realpath` to close symlink escape, requires the path-separator
 * boundary so `/projects/foo` does not match `/projects/foobar`, and
 * rejects NUL bytes outright. The configured `roots` themselves are
 * also `realpath`'d so a symlinked root still grants access to the
 * canonical directory.
 *
 * Returned path is the realpath — callers should use it for all
 * subsequent `claude` spawns / fs reads to avoid TOCTOU.
 */
import { realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';

export type CwdErrorCode = 'forbidden' | 'not-allowed';

export class CwdError extends Error {
  readonly code: CwdErrorCode;

  constructor(code: CwdErrorCode) {
    super(code);
    this.code = code;
    this.name = 'CwdError';
  }
}

export interface CwdAllowlist {
  readonly roots: readonly string[];
  /** Resolve + check `cwd` against the configured roots. */
  ensureAllowed(cwd: string): Promise<string>;
  /** Realpath of every configured root, expanded once at construction. */
  rootsExpanded(): Promise<readonly string[]>;
}

/**
 * Build an allowlist from the supplied root directories. Roots are
 * resolved against `process.cwd()` if relative. Realpath resolution
 * happens lazily on first check, so a missing root only fails when
 * actually used.
 */
export function createCwdAllowlist(
  roots: readonly string[],
): CwdAllowlist {
  const lexicalRoots = roots.map((r) => resolve(r));
  let realRootsCache: Promise<readonly string[]> | null = null;

  const rootsExpanded = (): Promise<readonly string[]> => {
    if (realRootsCache) return realRootsCache;
    realRootsCache = Promise.all(
      lexicalRoots.map((r) =>
        realpath(r).catch(() => {
          throw new CwdError('forbidden');
        }),
      ),
    );
    return realRootsCache;
  };

  return {
    roots: lexicalRoots,

    async ensureAllowed(cwd: string): Promise<string> {
      if (cwd.includes('\0')) throw new CwdError('forbidden');
      if (lexicalRoots.length === 0) throw new CwdError('not-allowed');

      const lexical = resolve(cwd);
      let real: string;
      try {
        real = await realpath(lexical);
      } catch {
        throw new CwdError('forbidden');
      }

      const reals = await rootsExpanded();
      for (const root of reals) {
        if (real === root || real.startsWith(root + sep)) {
          return real;
        }
      }
      throw new CwdError('not-allowed');
    },

    rootsExpanded,
  };
}
