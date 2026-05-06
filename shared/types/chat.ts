/**
 * Chat surface — shared types between server and frontend.
 *
 * v1 wires only the route surface; the spec types are also designed
 * to drive the v2 markdown embed atoms (chat-prompt / chat-history /
 * chat fences) without modification.
 */

export type PermissionMode =
  | 'default'
  | 'acceptEdits'
  | 'plan'
  | 'bypassPermissions';

export type BlockCategory =
  | 'behavior'
  | 'output'
  | 'scope'
  | 'style'
  | 'safety'
  | 'context';

export interface BlockSource {
  id: string;
  category: BlockCategory;
  label: string;
  body: string;
  builtin: boolean;
}

export interface PlacedBlock {
  instanceId: string;
  /** null for free-form blocks (no source category, neutral grey) */
  sourceId: string | null;
  /** null for free-form */
  category: BlockCategory | null;
  /** null for free-form (label-less); 'free-form' / 'context' for the others */
  label: string | null;
  body: string;
  /** present for context blocks; the relative path the body was generated from */
  contextPath?: string;
}

export interface Role {
  id: string;
  label: string;
  prefix: string;
  mode: PermissionMode;
  allowedTools: readonly string[];
  disallowedTools?: readonly string[];
  systemPromptAddendum?: string;
  description?: string;
  builtin: boolean;
}

/* ── Run / event types ───────────────────────────────────────────── */

export type ToolStatus = 'pending' | 'running' | 'done' | 'error' | 'aborted';

export type RunStatus =
  | 'spawned'
  | 'running'
  | 'done'
  | 'aborted'
  | 'timeout'
  | 'error';

export interface ToolCardEvent {
  kind: 'tool';
  id: string;
  toolName: string;
  status: ToolStatus;
  elapsedMs?: number;
  summary: string;
  /** monospace snippet shown for Bash/Grep/Glob/WebFetch/WebSearch and errors */
  snippet?: string;
}

export interface TextEvent {
  kind: 'text';
  id: string;
  /** markdown — rendered through doclang */
  body: string;
  streaming: boolean;
}

export interface ThinkingEvent {
  kind: 'thinking';
  id: string;
  body: string;
  elapsedMs: number;
}

export interface ResultEvent {
  kind: 'result';
  id: string;
  body: string;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
}

export interface QuestionOption {
  label: string;
  description: string;
  preview?: string;
}

export interface QuestionPayload {
  question: string;
  header: string; // ≤ 12 chars
  multiSelect: boolean;
  options: readonly QuestionOption[];
}

export interface QuestionAnswer {
  /** null for unanswered (still pending live, or recorded with no answer) */
  selected: readonly string[] | null;
  /** present when the user typed in the "Type something" textarea */
  typedText?: string;
  cancelled?: boolean;
}

export interface QuestionEvent {
  kind: 'question';
  id: string;
  payload: readonly QuestionPayload[];
  /** matching answers per question, keyed by question text */
  answers?: Record<string, QuestionAnswer>;
  resolved: boolean;
}

/**
 * Wire shape returned to the model by the `mcp__grove-ask__ask_user`
 * tool, also the `answer` body on `POST /api/chat/sessions/:id/answer`.
 *
 *   answers: Record<questionText, string | string[]>
 *
 * The Record is keyed by the original question text. Values are
 * `string` for single-select / typed-text picks; `string[]` for
 * multi-select. `cancelled` is set when the user dismissed the modal
 * without submitting — claude treats this as the model's hint to
 * abort cleanly rather than re-ask.
 */
export interface AskUserOutput {
  answers: Record<string, string | string[]>;
  cancelled?: boolean;
}

export interface StatusTerminalEvent {
  kind: 'terminal';
  id: string;
  status: 'aborted' | 'timeout' | 'error';
  message: string;
}

export type RenderEvent =
  | ToolCardEvent
  | TextEvent
  | ThinkingEvent
  | ResultEvent
  | QuestionEvent
  | StatusTerminalEvent;

/* ── Header / session summary ────────────────────────────────────── */

export interface RunHeader {
  role: string;
  mode: PermissionMode;
  cwd: string;
  status: RunStatus;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
  cacheTokens?: number;
}

export interface ChatSessionSummary {
  id: string;
  header: RunHeader;
}

/* ── Specs (drive both route and embed atoms) ────────────────────── */

export interface PromptSpec {
  role: string;
  mode?: PermissionMode;
  allowedTools?: readonly string[];
  cwd?: string;
  blocks: readonly PlacedBlock[];
  body?: string;
  readonly?: boolean;
  inlineRun?: boolean;
}

export type HistorySource =
  | { kind: 'live'; sessionId: string }
  | { kind: 'replay'; sessionId: string }
  | { kind: 'recorded'; events: readonly RenderEvent[] }
  | { kind: 'file'; path: string };

export interface HistorySpec {
  source: HistorySource;
  header?: Partial<RunHeader>;
  collapsed?: boolean;
  expandable?: boolean;
}
