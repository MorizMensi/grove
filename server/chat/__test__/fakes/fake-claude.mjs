#!/usr/bin/env node
/**
 * Fake `claude -p` for the chat-server integration suite. Ignores its
 * own argv (the SessionManager builds the same flag set as the real
 * claude binary) and emits a small fixture of stream-JSON frames to
 * stdout. The shape mirrors what `chat-stream.reducer` consumes so
 * the SSE end-to-end test exercises the full wire.
 *
 * Behavior is selected by FAKE_CLAUDE_MODE:
 *
 *   quick (default)   — emit init + assistant + result + exit 0
 *   slow              — emit init then 5 assistant frames at 50ms
 *                        cadence, then result + exit 0
 *   ignore-sigint     — installs a no-op SIGINT handler and idles in
 *                        slow mode; exits only on SIGTERM/SIGKILL
 *   fail              — emit init then exit non-zero
 */

const mode = process.env['FAKE_CLAUDE_MODE'] ?? 'quick';

function emit(obj) {
  process.stdout.write(JSON.stringify(obj) + '\n');
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

if (mode === 'ignore-sigint') {
  process.on('SIGINT', () => {
    /* no-op — used to verify the abort chain escalates to SIGTERM */
  });
}

(async () => {
  emit({ type: 'system', subtype: 'init', session_id: 'fake-claude-1' });

  if (mode === 'fail') {
    process.exit(2);
  }

  if (mode === 'slow' || mode === 'ignore-sigint') {
    for (let i = 0; i < 5; i++) {
      emit({
        type: 'assistant',
        message: {
          id: `m-${i}`,
          role: 'assistant',
          content: [{ type: 'text', text: `chunk ${i}` }],
        },
      });
      await sleep(50);
    }
    if (mode === 'ignore-sigint') {
      /* Idle until the parent sends SIGTERM. The setInterval keeps
       * the event loop alive without burning CPU. */
      setInterval(() => undefined, 1000);
      return;
    }
  } else {
    emit({
      type: 'assistant',
      message: {
        id: 'm-1',
        role: 'assistant',
        content: [{ type: 'text', text: 'hello from fake-claude' }],
      },
    });
  }

  emit({
    type: 'result',
    subtype: 'success',
    cost_usd: 0.0001,
    duration_ms: 5,
    num_turns: 1,
  });
  process.exit(0);
})().catch(() => process.exit(1));
