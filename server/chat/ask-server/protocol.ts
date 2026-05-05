/**
 * Pure MCP RPC handler for the grove-ask server. Implements the
 * minimum subset claude actually exercises:
 *
 *   - `initialize`     — handshake; returns protocolVersion +
 *                         capabilities.
 *   - `tools/list`     — advertises the single `ask_user` tool with
 *                         a JSON Schema that mirrors AskUserQuestion.
 *   - `tools/call`     — dispatches to `invokeAskUser(args)`; wraps
 *                         the resolved AskUserOutput as MCP content.
 *
 * Notifications (JSON-RPC messages with no `id`) return `null`; the
 * caller skips writing a response.
 */
export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: number | string | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export const ASK_USER_TOOL_NAME = 'ask_user';

/* JSON Schema for `ask_user` arguments. Mirrors `AskUserInput` in
 * design-prompting.md §"The grove-ask MCP server". The shape is
 * intentionally one-to-one with the built-in `AskUserQuestion` tool
 * so the model uses it without any prompt contortion. */
export const ASK_USER_INPUT_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      minItems: 1,
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          question: { type: 'string' },
          header: { type: 'string', maxLength: 12 },
          multiSelect: { type: 'boolean' },
          options: {
            type: 'array',
            minItems: 2,
            maxItems: 4,
            items: {
              type: 'object',
              properties: {
                label: { type: 'string' },
                description: { type: 'string' },
                preview: { type: 'string' },
              },
              required: ['label', 'description'],
              additionalProperties: false,
            },
          },
        },
        required: ['question', 'header', 'multiSelect', 'options'],
        additionalProperties: false,
      },
    },
  },
  required: ['questions'],
  additionalProperties: false,
} as const;

export const ASK_USER_TOOL_DESCRIPTOR = {
  name: ASK_USER_TOOL_NAME,
  description:
    'Ask the user one to four clarifying questions and wait for the answers. ' +
    'The user sees a popup with radios or checkboxes and an optional textarea; ' +
    'the answers come back keyed by the question text.',
  inputSchema: ASK_USER_INPUT_SCHEMA,
} as const;

export const SERVER_INFO = {
  name: 'grove-ask',
  version: '0.1.0',
} as const;

export const PROTOCOL_VERSION = '2024-11-05';

export interface AskInvoker {
  invokeAskUser(args: unknown): Promise<unknown>;
}

/**
 * Build an RPC handler closed over the bridge. Pure (no I/O of its
 * own) so it's trivially testable.
 */
export function makeRpcHandler(
  invoker: AskInvoker,
): (req: JsonRpcRequest) => Promise<JsonRpcResponse | null> {
  return async (req: JsonRpcRequest): Promise<JsonRpcResponse | null> => {
    /* Notifications carry no id and expect no response. */
    if (req.id === undefined || req.id === null) return null;

    switch (req.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id: req.id,
          result: {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            serverInfo: SERVER_INFO,
          },
        };

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id: req.id,
          result: { tools: [ASK_USER_TOOL_DESCRIPTOR] },
        };

      case 'tools/call': {
        const params = (req.params ?? {}) as {
          name?: string;
          arguments?: unknown;
        };
        if (params.name !== ASK_USER_TOOL_NAME) {
          return {
            jsonrpc: '2.0',
            id: req.id,
            error: {
              code: -32601,
              message: `unknown tool: ${String(params.name)}`,
            },
          };
        }
        try {
          const result = await invoker.invokeAskUser(params.arguments ?? {});
          return {
            jsonrpc: '2.0',
            id: req.id,
            result: {
              content: [{ type: 'text', text: JSON.stringify(result) }],
            },
          };
        } catch (err) {
          return {
            jsonrpc: '2.0',
            id: req.id,
            error: {
              code: -32000,
              message: errMsg(err),
            },
          };
        }
      }

      default:
        return {
          jsonrpc: '2.0',
          id: req.id,
          error: { code: -32601, message: `method not found: ${req.method}` },
        };
    }
  };
}

function errMsg(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}
