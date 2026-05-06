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
  AskUserOutput,
  PermissionMode,
  QuestionAnswer,
  QuestionEvent,
  QuestionOption,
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

/**
 * Synthetic answer frame the server writes alongside the JSONL log
 * when `POST /answer` resolves a pending question. Spec §"Streaming
 * and the on-the-wire event model" line 1376-1380:
 *
 *   "for replay … `question` events are resolved against the
 *    matching `answer` events at parse time so the inline card can
 *    show 'what the user chose' without UI interaction."
 */
export interface AnswerFrame {
  type: 'answer';
  id: string;
  answer: AskUserOutput;
}

export type StreamFrame =
  | SystemInitFrame
  | AssistantFrame
  | UserFrame
  | ResultFrame
  | QuestionFrame
  | AnswerFrame
  | StatusFrame;

/* ── State ───────────────────────────────────────────────────────── */

export interface ReducerState {
  events: readonly RenderEvent[];
  header: Partial<RunHeader>;
  /** tool_use_id → index into `events` for fold-on-tool-result. */
  toolIndex: Readonly<Record<string, number>>;
  /** tool_use_id → millisecond timestamp captured at tool_use time;
   *  foldToolResult subtracts to populate ToolCardEvent.elapsedMs. */
  toolStarts: Readonly<Record<string, number>>;
}

export const initialState: ReducerState = Object.freeze({
  events: [],
  header: {},
  toolIndex: {},
  toolStarts: {},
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
    case 'answer':
      return reduceAnswer(state, frame);
    case 'status':
      return reduceStatus(state, frame);
    default:
      /* Unknown frame.type — Claude can emit stream_event, compact,
       * etc. that the reducer doesn't model. Returning state keeps
       * the subscriber chain alive instead of propagating undefined,
       * which would crash `state.events` reads downstream. */
      return state;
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
  const message = frame.message;
  if (!message || !Array.isArray(message.content)) return state;
  const messageId = message.id ?? 'asst';
  /* Sub-block index is appended to the message id only for thinking
   * and tool blocks, which need stable per-block identity. Text
   * blocks share the message id so multiple `text` blocks in one
   * frame (or successive frames of the same streaming message)
   * coalesce into one TextEvent — spec §"Streaming and the
   * on-the-wire event model" + reducer review HIGH item 11
   * ("creates a new TextEvent per stream chunk… one card per
   * assistant turn, not one per token"). */
  let blockIdx = 0;
  for (const block of message.content) {
    next = applyAssistantBlock(next, block, messageId, blockIdx);
    if (block.type !== 'text') blockIdx++;
  }
  return next;
}

function applyAssistantBlock(
  state: ReducerState,
  block: AssistantBlock,
  messageId: string,
  blockIdx: number,
): ReducerState {
  if (block.type === 'text') {
    /* Append to the trailing TextEvent if it shares the same
     * messageId — claude streams a single assistant turn as
     * multiple `text` blocks across multiple frames; without
     * coalescing the run-view would render N caret-blinking
     * cards per turn. */
    const trailing = state.events[state.events.length - 1];
    if (
      trailing &&
      trailing.kind === 'text' &&
      trailing.id === messageId &&
      trailing.streaming
    ) {
      const updated: TextEvent = {
        ...trailing,
        body: trailing.body + block.text,
      };
      const events = [...state.events.slice(0, -1), updated];
      return { ...state, events };
    }
    const ev: TextEvent = {
      kind: 'text',
      id: messageId,
      body: block.text,
      streaming: true,
    };
    return { ...state, events: [...state.events, ev] };
  }
  if (block.type === 'thinking') {
    const ev: ThinkingEvent = {
      kind: 'thinking',
      id: `${messageId}-thinking-${blockIdx}`,
      body: block.thinking,
      elapsedMs: 0,
    };
    return { ...state, events: [...state.events, ev] };
  }
  /* tool_use — block.id is the unique tool_use_id. Stamp the start
   * time so foldToolResult can compute elapsedMs (spec §"Tool card
   * anatomy" — meta(elapsed) shown). */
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
    toolStarts: { ...state.toolStarts, [block.id]: nowMs() },
  };
}

function nowMs(): number {
  return Date.now();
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
  const content = frame.message?.content;
  if (!Array.isArray(content)) return state;
  for (const block of content) {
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
  const startedAtMs = state.toolStarts[block.tool_use_id];
  const elapsedMs =
    startedAtMs !== undefined ? Math.max(0, nowMs() - startedAtMs) : undefined;
  const updated: ToolCardEvent = {
    ...target,
    status,
    snippet: snippet || target.snippet,
    ...(elapsedMs !== undefined ? { elapsedMs } : {}),
  };
  const events = [...state.events];
  events[idx] = updated;
  /* Drop the start timestamp — the tool has finished and the index
   * stays valid for any retry/replay path. */
  const { [block.tool_use_id]: _drop, ...remainingStarts } = state.toolStarts;
  return { ...state, events, toolStarts: remainingStarts };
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

function reduceAnswer(
  state: ReducerState,
  frame: AnswerFrame,
): ReducerState {
  /* Find the matching question event by id and merge the answers
   * map. If no question is found (out-of-order frame, truncated
   * log) the frame is dropped — the UI has no question card to
   * decorate. */
  const idx = state.events.findIndex(
    (e) => e.kind === 'question' && e.id === frame.id,
  );
  if (idx < 0) return state;
  const target = state.events[idx];
  if (target.kind !== 'question') return state;
  const answers = reconstructAnswerMap(target, frame.answer);
  const updated: QuestionEvent = {
    ...target,
    resolved: true,
    answers,
  };
  const events = [...state.events];
  events[idx] = updated;
  return { ...state, events };
}

/**
 * Map an AskUserOutput (Record<questionText, string|string[]>) back
 * onto the modal's QuestionAnswer shape (selected: string[]|null +
 * typedText). For each question in the payload, look up the answer
 * by question text and decide whether each value matches a known
 * option label (radio/checkbox pick) or fell out of the option set
 * ("Type something" content).
 */
function reconstructAnswerMap(
  question: QuestionEvent,
  output: AskUserOutput,
): Record<string, QuestionAnswer> {
  const out: Record<string, QuestionAnswer> = {};
  const cancelled = output.cancelled === true;
  const payload = Array.isArray(question.payload) ? question.payload : [];
  for (const q of payload) {
    const value = output.answers[q.question];
    if (value === undefined) {
      /* No answer recorded for this question — mark unanswered.
       * The cancelled tag still rides along when the whole batch
       * was abandoned so the inline replay card faders the entire
       * stack. */
      out[q.question] = {
        selected: null,
        ...(cancelled ? { cancelled: true as const } : {}),
      };
      continue;
    }
    out[q.question] = reconstructAnswer(value, q.options, cancelled);
  }
  return out;
}

function reconstructAnswer(
  value: string | readonly string[],
  options: readonly QuestionOption[],
  cancelled: boolean | undefined,
): QuestionAnswer {
  const labels = new Set(options.map((o) => o.label));
  const cancelTag = cancelled ? { cancelled: true as const } : {};
  if (Array.isArray(value)) {
    const selected: string[] = [];
    let typed: string | undefined;
    for (const item of value) {
      if (typeof item !== 'string') continue;
      if (labels.has(item)) selected.push(item);
      else typed = item;
    }
    return {
      selected,
      ...(typed !== undefined ? { typedText: typed } : {}),
      ...cancelTag,
    };
  }
  const v = String(value);
  if (labels.has(v)) return { selected: [v], ...cancelTag };
  return { selected: null, typedText: v, ...cancelTag };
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
