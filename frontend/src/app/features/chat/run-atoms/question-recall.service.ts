import { Injectable } from '@angular/core';

/**
 * In-memory store of prior answers keyed by (sessionId, questionText).
 * Spec §"The modal — Recall": when the same question text comes back
 * inside one session, the previous answer pre-fills (radios pre-checked,
 * "Type something" textarea pre-filled). The store lives only in the
 * browser tab — discarded on reload, never persisted to localStorage —
 * because this is a per-run quality-of-life win, not a long-term
 * preference.
 *
 * The shape of an answer mirrors AskUserOutput.answers values:
 *   - `string` for single-select picks (radio label OR typed text)
 *   - `string[]` for multi-select arrays (with optional typed-text tail)
 */
@Injectable({ providedIn: 'root' })
export class QuestionRecallService {
  private readonly memory = new Map<
    string,
    Map<string, string | readonly string[]>
  >();

  /** Read the prior answer for a question text in a given session. */
  recall(
    sessionId: string,
    questionText: string,
  ): string | readonly string[] | undefined {
    if (!sessionId) return undefined;
    return this.memory.get(sessionId)?.get(questionText);
  }

  /**
   * Record the user's answer batch for a session. Called from the
   * question modal's submit() so subsequent same-question payloads
   * within the same session can pre-fill.
   */
  remember(
    sessionId: string,
    answers: Record<string, string | readonly string[]>,
  ): void {
    if (!sessionId) return;
    let session = this.memory.get(sessionId);
    if (!session) {
      session = new Map();
      this.memory.set(sessionId, session);
    }
    for (const [question, answer] of Object.entries(answers)) {
      session.set(question, answer);
    }
  }

  /** Test hook: drop everything. */
  clearAll(): void {
    this.memory.clear();
  }
}
