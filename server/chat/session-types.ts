/**
 * Server-side chat session shapes. Lives next to `chat-router.ts`
 * because the route handlers need a place to type the in-memory map
 * without dragging in process / claude-runner concerns from later
 * phases.
 */
import type { PermissionMode, RunStatus } from '../../shared/types/chat.js';

export type SessionStatus = RunStatus;

export interface ChatSession {
  id: string;
  cwd: string;
  role: string;
  mode: PermissionMode;
  status: SessionStatus;
  startedAt: string;
  endedAt?: string;
  durationMs?: number;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
  exitCode?: number;
}
