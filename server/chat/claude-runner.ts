/**
 * Pure argv + env builder for `claude -p` spawns.
 *
 * No process management, no spawn — those live in `session-manager.ts`.
 * This module's only job is to translate a validated `SpawnRequest`
 * into the exact argv array and environment that should be handed to
 * `child_process.spawn`. Pure so it's trivially testable.
 *
 * Two contracts that matter for the security story:
 *
 *   1. `AskUserQuestion` is *unconditionally* appended to
 *      `--disallowedTools` regardless of what the role declared. The
 *      model is always routed through `mcp__grove-ask__ask_user`,
 *      which is the only path that can surface a question into the
 *      browser. Spec: design-prompting.md §"Security model".
 *
 *   2. `ANTHROPIC_*` env vars are dropped from the child's
 *      environment so the chat surface always hits Anthropic's real
 *      endpoint with the operator's real `claude` config — never an
 *      `aclaude`-style override the parent process inherited.
 */
import type { PermissionMode } from '../../shared/types/chat.js';

export interface SpawnRequest {
  /** The fully assembled prompt the user composed. */
  prompt: string;
  /** Permission mode forwarded to `--permission-mode`. */
  mode: PermissionMode;
  /** Tool whitelist forwarded to `--allowedTools` (comma-joined). */
  allowedTools: readonly string[];
  /** Caller-provided extra disallowed tools. AskUserQuestion is added too. */
  disallowedTools?: readonly string[];
  /** Optional system-prompt addendum forwarded to `--append-system-prompt`. */
  systemPromptAddendum?: string;
  /** Working directory for the spawn (also passed via spawn options). */
  cwd: string;
  /** Path to the per-session `--mcp-config` JSON file. */
  mcpConfigPath: string;
}

export interface SpawnPlan {
  /** Bare command — no shell. */
  command: string;
  /** Argv passed to `execFile`-style spawn. */
  argv: readonly string[];
  /** Working directory for the spawn. */
  cwd: string;
  /** Scrubbed environment for the child. */
  env: NodeJS.ProcessEnv;
}

const ASK_USER_TOOL = 'AskUserQuestion';

const DEFAULT_COMMAND = 'claude';

/**
 * Drop `ANTHROPIC_*` overrides so the chat surface always uses
 * whatever `claude` is configured with on this host.
 *
 * Other env scrubs we deliberately don't do:
 *   - `PATH` is preserved so the operator's `claude` shim resolves.
 *   - `HOME` is preserved so `~/.config/claude` is found.
 *   - `LANG`, `LC_*`, `TERM`, `EDITOR` are preserved for ergonomics.
 */
export function scrubEnv(parent: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const next: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(parent)) {
    if (key.startsWith('ANTHROPIC_')) continue;
    next[key] = value;
  }
  return next;
}

export interface BuildOpts {
  /** Override for the executable name. Tests pass a fake script path. */
  command?: string;
  /** Override for the parent env. Defaults to `process.env`. */
  parentEnv?: NodeJS.ProcessEnv;
}

/**
 * Compose the full spawn plan for a chat session. Pure: no fs, no
 * spawn, no clock.
 */
export function buildSpawnPlan(
  req: SpawnRequest,
  opts: BuildOpts = {},
): SpawnPlan {
  const command = opts.command ?? DEFAULT_COMMAND;
  const argv: string[] = ['-p'];

  /* Output shape — always JSONL, always verbose. The reducer pins
   * the wire format, so changing this would break the client. */
  argv.push('--output-format', 'stream-json');
  argv.push('--verbose');

  argv.push('--mcp-config', req.mcpConfigPath);

  /* Permission mode. The server already validated `req.mode` is one
   * of the four known values; we forward verbatim. */
  argv.push('--permission-mode', req.mode);

  if (req.allowedTools.length > 0) {
    argv.push('--allowedTools', req.allowedTools.join(','));
  }

  /* AskUserQuestion is unconditional — see module docstring. Caller
   * may add more tools to the disallow list. */
  const disallow = new Set<string>(req.disallowedTools ?? []);
  disallow.add(ASK_USER_TOOL);
  argv.push('--disallowedTools', [...disallow].join(','));

  if (req.systemPromptAddendum && req.systemPromptAddendum.length > 0) {
    argv.push('--append-system-prompt', req.systemPromptAddendum);
  }

  /* Use `--` to terminate option parsing so a prompt that begins
   * with a dash is forwarded literally. The prompt itself is the
   * single positional argument. */
  argv.push('--', req.prompt);

  return {
    command,
    argv,
    cwd: req.cwd,
    env: scrubEnv(opts.parentEnv ?? process.env),
  };
}
