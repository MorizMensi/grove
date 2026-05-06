/**
 * Chat-stream reducer — pure (state, frame) → state mapping for the
 * SSE stream feeding the run view.
 *
 * Frames the reducer accepts are documented in
 * design-prompting.md §"Streaming and the on-the-wire event model":
 *
 * - `system` / `assistant` / `user` / `result` — verbatim Claude Code
 *   stream-JSON frames.
 * - `question` — synthetic, from the grove-ask MCP bridge.
 * - `status` — synthetic lifecycle (spawned / aborted / timeout /
 *   done / error).
 *
 * The reducer's contract is:
 *
 * - Pure: same input + state always yields the same output.
 * - Immutable: never mutates `state`.
 * - Tool fold: a `tool_result` content block is matched against the
 *   originating `tool_use` event by `tool_use_id` and folded into
 *   that event's `status` + `snippet`. The list never grows a
 *   separate "result" entry alongside the call.
 *
 * The same reducer drives live SSE and JSONL replay — replay is a
 * frame-by-frame call sequence with no extra wiring.
 */
import type {
  PermissionMode,
  QuestionAnswer,
  QuestionPayload,
  RenderEvent,
  ResultEvent,
  RunHeader,
  TextEvent,
  ThinkingEvent,
  ToolCardEvent,
  ToolStatus,
} from '@shared/types/chat';

/* ── Frame types ─────────────────────────────────────────────────── */

export interface SystemInitFrame {
  type: 'system';
  subtype: 'init';
  session_id?: string;
  cwd?: string;
  model?: string;
  tools?: readonly string[];
  permissionMode?: PermissionMode;
}

export type AssistantBlock =
  | { type: 'text'; text: string }
  | { type: 'thinking'; thinking: string }
  | { type: 'tool_use'; id: string; name: string; input?: unknown };

export interface AssistantFrame {
  type: 'assistant';
  message: {
    id?: string;
    content: readonly AssistantBlock[];
  };
}

export type UserBlock = {
  type: 'tool_result';
  tool_use_id: string;
  content: string | readonly unknown[];
  is_error?: boolean;
};

export interface UserFrame {
  type: 'user';
  message: {
    content: readonly UserBlock[];
  };
}

export interface ResultFrame {
  type: 'result';
  subtype?: string;
  duration_ms?: number;
  total_cost_usd?: number;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_read_input_tokens?: number;
  };
  result?: string;
}

export interface QuestionFrame {
  type: 'question';
  id: string;
  payload: readonly QuestionPayload[];
  resolved?: boolean;
  answers?: Record<string, QuestionAnswer>;
}

export interface StatusFrame {
  type: 'status';
  state: 'spawned' | 'aborted' | 'timeout' | 'done' | 'error';
  exitCode?: number;
  message?: string;
}

export type StreamFrame =
  | SystemInitFrame
  | AssistantFrame
  | UserFrame
  | ResultFrame
  | QuestionFrame
  | StatusFrame;

/* ── State ───────────────────────────────────────────────────────── */

export interface ReducerState {
  events: readonly RenderEvent[];
  header: Partial<RunHeader>;
  /** tool_use_id → index into `events` for fold-on-tool-result. */
  toolIndex: Readonly<Record<string, number>>;
}

export const initialState: ReducerState = Object.freeze({
  events: [],
  header: {},
  toolIndex: {},
});

/* ── Reducer ─────────────────────────────────────────────────────── */

export function reduce(
  state: ReducerState,
  frame: StreamFrame,
): ReducerState {
  switch (frame.type) {
    case 'system':
      return reduceSystem(state, frame);
    case 'assistant':
      return reduceAssistant(state, frame);
    case 'user':
      return reduceUser(state, frame);
    case 'result':
      return reduceResult(state, frame);
    case 'question':
      return reduceQuestion(state, frame);
    case 'status':
      return reduceStatus(state, frame);
  }
}

export function reduceMany(
  state: ReducerState,
  frames: readonly StreamFrame[],
): ReducerState {
  return frames.reduce(reduce, state);
}

/* ── system / init ───────────────────────────────────────────────── */

function reduceSystem(
  state: ReducerState,
  frame: SystemInitFrame,
): ReducerState {
  if (frame.subtype !== 'init') return state;
  return {
    ...state,
    header: {
      ...state.header,
      cwd: frame.cwd ?? state.header.cwd ?? '',
      mode: frame.permissionMode ?? state.header.mode ?? 'default',
      status: 'running',
    },
  };
}

/* ── assistant — text / thinking / tool_use ──────────────────────── */

function reduceAssistant(
  state: ReducerState,
  frame: AssistantFrame,
): ReducerState {
  let next = state;
  let blockIdx = 0;
  for (const block of frame.message.content) {
    const id = `${frame.message.id ?? 'asst'}-${blockIdx++}`;
    next = applyAssistantBlock(next, block, id);
  }
  return next;
}

function applyAssistantBlock(
  state: ReducerState,
  block: AssistantBlock,
  id: string,
): ReducerState {
  if (block.type === 'text') {
    const ev: TextEvent = {
      kind: 'text',
      id,
      body: block.text,
      streaming: true,
    };
    return { ...state, events: [...state.events, ev] };
  }
  if (block.type === 'thinking') {
    const ev: ThinkingEvent = {
      kind: 'thinking',
      id,
      body: block.thinking,
      elapsedMs: 0,
    };
    return { ...state, events: [...state.events, ev] };
  }
  /* tool_use */
  const ev: ToolCardEvent = {
    kind: 'tool',
    id: block.id,
    toolName: block.name,
    status: 'running',
    summary: summarizeToolInput(block.name, block.input),
  };
  const events = [...state.events, ev];
  return {
    ...state,
    events,
    toolIndex: { ...state.toolIndex, [block.id]: events.length - 1 },
  };
}

function summarizeToolInput(name: string, input: unknown): string {
  if (!input || typeof input !== 'object') return name;
  const obj = input as Record<string, unknown>;
  /* Best-effort summary mirroring claude-pretty: pick the most
   * salient field per tool. The full reducer-driven UI calls into
   * the existing `event-tool` atom which formats further; this
   * string is the fallback line. */
  if (typeof obj['file_path'] === 'string') {
    return `${name} ${obj['file_path']}`;
  }
  if (typeof obj['path'] === 'string') {
    return `${name} ${obj['path']}`;
  }
  if (typeof obj['command'] === 'string') {
    return obj['command'] as string;
  }
  if (typeof obj['pattern'] === 'string') {
    return `${name} ${JSON.stringify(obj['pattern'])}`;
  }
  if (typeof obj['url'] === 'string') {
    return `${name} ${obj['url']}`;
  }
  return name;
}

/* ── user — tool_result fold ─────────────────────────────────────── */

function reduceUser(
  state: ReducerState,
  frame: UserFrame,
): ReducerState {
  let next = state;
  for (const block of frame.message.content) {
    if (block.type !== 'tool_result') continue;
    next = foldToolResult(next, block);
  }
  return next;
}

function foldToolResult(
  state: ReducerState,
  block: UserBlock,
): ReducerState {
  const idx = state.toolIndex[block.tool_use_id];
  if (idx === undefined) return state;
  const target = state.events[idx];
  if (!target || target.kind !== 'tool') return state;
  const status: ToolStatus = block.is_error ? 'error' : 'done';
  const snippet = stringifyToolResult(block.content);
  const updated: ToolCardEvent = {
    ...target,
    status,
    snippet: snippet || target.snippet,
  };
  const events = [...state.events];
  events[idx] = updated;
  return { ...state, events };
}

function stringifyToolResult(content: UserBlock['content']): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (
          part &&
          typeof part === 'object' &&
          'text' in part &&
          typeof (part as { text: unknown }).text === 'string'
        ) {
          return (part as { text: string }).text;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

/* ── result ──────────────────────────────────────────────────────── */

function reduceResult(
  state: ReducerState,
  frame: ResultFrame,
): ReducerState {
  const ev: ResultEvent = {
    kind: 'result',
    id: 'result',
    body: frame.result ?? '',
    costUsd: frame.total_cost_usd,
    tokensIn: frame.usage?.input_tokens,
    tokensOut: frame.usage?.output_tokens,
  };
  /* Finalize any streaming text. */
  const events = state.events.map((e) =>
    e.kind === 'text' && e.streaming ? { ...e, streaming: false } : e,
  );
  return {
    ...state,
    events: [...events, ev],
    header: {
      ...state.header,
      durationMs: frame.duration_ms,
      costUsd: frame.total_cost_usd,
      tokensIn: frame.usage?.input_tokens,
      tokensOut: frame.usage?.output_tokens,
      cacheTokens: frame.usage?.cache_read_input_tokens,
      status: state.header.status === 'aborted' ? 'aborted' : 'done',
    },
  };
}

/* ── question / status ───────────────────────────────────────────── */

function reduceQuestion(
  state: ReducerState,
  frame: QuestionFrame,
): ReducerState {
  return {
    ...state,
    events: [
      ...state.events,
      {
        kind: 'question',
        id: frame.id,
        payload: frame.payload,
        resolved: frame.resolved ?? false,
        answers: frame.answers,
      },
    ],
  };
}

function reduceStatus(
  state: ReducerState,
  frame: StatusFrame,
): ReducerState {
  const headerStatus: RunHeader['status'] =
    frame.state === 'spawned'
      ? 'spawned'
      : frame.state === 'done'
        ? 'done'
        : frame.state;

  let events = state.events;
  if (
    frame.state === 'aborted' ||
    frame.state === 'timeout' ||
    frame.state === 'error'
  ) {
    events = [
      ...events,
      {
        kind: 'terminal',
        id: `terminal-${frame.state}`,
        status: frame.state,
        message: frame.message ?? defaultStatusMessage(frame),
      },
    ];
  }
  return {
    ...state,
    events,
    header: { ...state.header, status: headerStatus },
  };
}

function defaultStatusMessage(frame: StatusFrame): string {
  switch (frame.state) {
    case 'aborted':
      return 'Run aborted by user.';
    case 'timeout':
      /* Bare-frame fallback when the server-side message is absent.
       * Spec §1477 names the 30-minute cap explicitly; the real-mode
       * server overrides this in session-manager so the wall-clock
       * value matches the configured cap. */
      return 'Run hit the 30-minute wall clock and was terminated.';
    case 'error':
      return frame.exitCode
        ? `Run exited with code ${frame.exitCode}.`
        : 'Run failed.';
    default:
      return '';
  }
}
