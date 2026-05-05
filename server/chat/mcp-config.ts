/**
 * Per-session `--mcp-config` tmpfile generator.
 *
 * Each chat session needs its own MCP config because the
 * `GROVE_CHAT_SESSION_ID` and `GROVE_CHAT_SOCKET` env vars are
 * baked into the config — they're how the spawned grove-ask MCP
 * child finds its parent. The file lives under `os.tmpdir()` and is
 * deleted when the session ends.
 *
 * Output shape:
 *
 *   {
 *     "mcpServers": {
 *       "grove-ask": {
 *         "command": "node",
 *         "args": ["/abs/path/to/ask-server/index.js"],
 *         "env": {
 *           "GROVE_CHAT_SOCKET": "/tmp/grove-chat-<sid>.sock",
 *           "GROVE_CHAT_SESSION_ID": "<sid>"
 *         }
 *       }
 *     }
 *   }
 */
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));

/* In production this resolves to `dist/server/chat/ask-server/index.js`,
 * a sibling of the compiled mcp-config.js. Tests inject an explicit
 * `askServerPath` so the build step isn't a prerequisite. */
const DEFAULT_ASK_SERVER = join(HERE, 'ask-server', 'index.js');

export interface McpConfigOptions {
  sessionId: string;
  socketPath: string;
  /** Path to the grove-ask bin entry. Defaults to the built sibling. */
  askServerPath?: string;
  /** Override the parent dir for the tmpfile. Defaults to os.tmpdir(). */
  tmpDir?: string;
  /** Override `node` for the spawn (tests pass `process.execPath`). */
  nodeBin?: string;
}

export interface McpConfigHandle {
  /** Absolute path to pass via `--mcp-config`. */
  path: string;
  /** Idempotent. Removes the file and (if we created it) its tmp dir. */
  cleanup(): Promise<void>;
}

export interface McpConfigContent {
  mcpServers: {
    'grove-ask': {
      command: string;
      args: string[];
      env: Record<string, string>;
    };
  };
}

export function buildMcpConfigContent(
  opts: McpConfigOptions,
): McpConfigContent {
  return {
    mcpServers: {
      'grove-ask': {
        command: opts.nodeBin ?? 'node',
        args: [opts.askServerPath ?? DEFAULT_ASK_SERVER],
        env: {
          GROVE_CHAT_SOCKET: opts.socketPath,
          GROVE_CHAT_SESSION_ID: opts.sessionId,
        },
      },
    },
  };
}

export async function writeMcpConfig(
  opts: McpConfigOptions,
): Promise<McpConfigHandle> {
  const ownsDir = opts.tmpDir === undefined;
  const dir = opts.tmpDir ?? (await mkdtemp(join(tmpdir(), 'grove-mcp-')));
  const path = join(dir, 'mcp.json');
  await writeFile(
    path,
    JSON.stringify(buildMcpConfigContent(opts), null, 2),
    'utf8',
  );
  let cleaned = false;
  return {
    path,
    cleanup: async () => {
      if (cleaned) return;
      cleaned = true;
      await rm(path, { force: true });
      if (ownsDir) await rm(dir, { recursive: true, force: true });
    },
  };
}
