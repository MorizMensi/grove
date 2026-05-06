import {
  initialState,
  reduce,
  reduceMany,
  type AssistantFrame,
  type QuestionFrame,
  type ResultFrame,
  type StatusFrame,
  type StreamFrame,
  type SystemInitFrame,
  type UserFrame,
} from './chat-stream.reducer';

import type { ToolCardEvent } from '@shared/types/chat';

/* ── helpers ─────────────────────────────────────────────────────── */

function sysInit(
  overrides: Partial<SystemInitFrame> = {},
): SystemInitFrame {
  return {
    type: 'system',
    subtype: 'init',
    cwd: '/work/grove',
    permissionMode: 'plan',
    ...overrides,
  };
}

function asst(
  content: AssistantFrame['message']['content'],
  id = 'asst-1',
): AssistantFrame {
  return { type: 'assistant', message: { id, content } };
}

function user(
  content: UserFrame['message']['content'],
): UserFrame {
  return { type: 'user', message: { content } };
}

function result(overrides: Partial<ResultFrame> = {}): ResultFrame {
  return {
    type: 'result',
    duration_ms: 1000,
    total_cost_usd: 0.012,
    usage: {
      input_tokens: 100,
      output_tokens: 50,
      cache_read_input_tokens: 200,
    },
    result: 'final answer',
    ...overrides,
  };
}

function question(overrides: Partial<QuestionFrame> = {}): QuestionFrame {
  return {
    type: 'question',
    id: 'q-1',
    payload: [
      {
        question: 'Continue?',
        header: 'Cont',
        multiSelect: false,
        options: [
          { label: 'Yes', description: 'Proceed' },
          { label: 'No', description: 'Stop' },
        ],
      },
    ],
    resolved: false,
    ...overrides,
  };
}

function status(state: StatusFrame['state'], extra: Partial<StatusFrame> = {}): StatusFrame {
  return { type: 'status', state, ...extra };
}

/* ── system / init ───────────────────────────────────────────────── */

describe('reduce — system/init', () => {
  it('seeds cwd, mode, status from the init frame', () => {
    const next = reduce(initialState, sysInit());
    expect(next.header.cwd).toBe('/work/grove');
    expect(next.header.mode).toBe('plan');
    expect(next.header.status).toBe('running');
  });

  it('falls back to default mode when none is provided', () => {
    const next = reduce(initialState, sysInit({ permissionMode: undefined }));
    expect(next.header.mode).toBe('default');
  });

  it('preserves existing header fields not present in the frame', () => {
    const seeded = reduce(initialState, sysInit({ cwd: '/seed' }));
    const next = reduce(seeded, sysInit({ cwd: undefined }));
    expect(next.header.cwd).toBe('/seed');
  });

  it('ignores non-init system frames', () => {
    const frame = {
      type: 'system',
      subtype: 'compact-boundary',
    } as unknown as SystemInitFrame;
    const next = reduce(initialState, frame);
    expect(next).toBe(initialState);
  });

  it('does not mutate the input state', () => {
    const before = JSON.stringify(initialState);
    reduce(initialState, sysInit());
    expect(JSON.stringify(initialState)).toBe(before);
  });
});

/* ── assistant — text / thinking / tool_use ──────────────────────── */

describe('reduce — assistant', () => {
  it('appends a streaming text event for a text block', () => {
    const next = reduce(
      initialState,
      asst([{ type: 'text', text: 'hello world' }]),
    );
    expect(next.events.length).toBe(1);
    const ev = next.events[0];
    expect(ev.kind).toBe('text');
    if (ev.kind === 'text') {
      expect(ev.body).toBe('hello world');
      expect(ev.streaming).toBeTrue();
    }
  });

  it('appends a thinking event with elapsed=0 placeholder', () => {
    const next = reduce(
      initialState,
      asst([{ type: 'thinking', thinking: 'pondering...' }]),
    );
    expect(next.events.length).toBe(1);
    const ev = next.events[0];
    if (ev.kind === 'thinking') {
      expect(ev.body).toBe('pondering...');
      expect(ev.elapsedMs).toBe(0);
    } else {
      fail('expected thinking event');
    }
  });

  it('appends a running tool card and indexes it by tool_use_id', () => {
    const next = reduce(
      initialState,
      asst([
        {
          type: 'tool_use',
          id: 'toolu_01',
          name: 'Read',
          input: { file_path: '/repo/x.ts' },
        },
      ]),
    );
    expect(next.events.length).toBe(1);
    const ev = next.events[0] as ToolCardEvent;
    expect(ev.kind).toBe('tool');
    expect(ev.id).toBe('toolu_01');
    expect(ev.toolName).toBe('Read');
    expect(ev.status).toBe('running');
    expect(ev.summary).toBe('Read /repo/x.ts');
    expect(next.toolIndex['toolu_01']).toBe(0);
  });

  it('summarizes Bash by command, not by name', () => {
    const next = reduce(
      initialState,
      asst([
        {
          type: 'tool_use',
          id: 'toolu_b',
          name: 'Bash',
          input: { command: 'npm run test' },
        },
      ]),
    );
    expect((next.events[0] as ToolCardEvent).summary).toBe('npm run test');
  });

  it('summarizes Grep by pattern', () => {
    const next = reduce(
      initialState,
      asst([
        {
          type: 'tool_use',
          id: 'toolu_g',
          name: 'Grep',
          input: { pattern: 'TODO' },
        },
      ]),
    );
    expect((next.events[0] as ToolCardEvent).summary).toBe('Grep "TODO"');
  });

  it('falls back to the bare tool name when no salient field is found', () => {
    const next = reduce(
      initialState,
      asst([{ type: 'tool_use', id: 'toolu_z', name: 'Custom', input: {} }]),
    );
    expect((next.events[0] as ToolCardEvent).summary).toBe('Custom');
  });

  it('coalesces successive text blocks of the same message into one event', () => {
    /* Spec §"Streaming and the on-the-wire event model": claude
     * streams a single assistant turn as multiple `text` blocks
     * across multiple frames. The reducer must aggregate them into
     * one TextEvent so the run-view renders a single
     * caret-blinking card per turn, not N. */
    let state = reduce(
      initialState,
      asst([{ type: 'text', text: 'hello ' }], 'msg-1'),
    );
    state = reduce(state, asst([{ type: 'text', text: 'world' }], 'msg-1'));
    state = reduce(state, asst([{ type: 'text', text: '!' }], 'msg-1'));
    expect(state.events.length).toBe(1);
    const ev = state.events[0];
    if (ev.kind === 'text') {
      expect(ev.body).toBe('hello world!');
      expect(ev.streaming).toBeTrue();
    } else {
      fail('expected single coalesced text event');
    }
  });

  it('starts a new text event when the message id changes', () => {
    let state = reduce(
      initialState,
      asst([{ type: 'text', text: 'first turn' }], 'msg-1'),
    );
    state = reduce(
      state,
      asst([{ type: 'text', text: 'second turn' }], 'msg-2'),
    );
    expect(state.events.length).toBe(2);
    expect(state.events.map((e) => e.kind === 'text' && e.body)).toEqual([
      'first turn',
      'second turn',
    ]);
  });

  it('does not coalesce text into a finalized prior text event', () => {
    /* Once `streaming` flips to false (on result frame), a later
     * text block with the same id must NOT mutate the finalized
     * card — it starts a fresh streaming card. */
    let state = reduce(
      initialState,
      asst([{ type: 'text', text: 'done' }], 'msg-1'),
    );
    state = reduce(state, result());
    state = reduce(
      state,
      asst([{ type: 'text', text: 'extra' }], 'msg-1'),
    );
    /* Result event got inserted between two text events. */
    expect(state.events.map((e) => e.kind)).toEqual([
      'text',
      'result',
      'text',
    ]);
  });

  it('threads multiple blocks of the same message through in order', () => {
    const next = reduce(
      initialState,
      asst(
        [
          { type: 'thinking', thinking: 'hmm' },
          { type: 'text', text: 'hello' },
          { type: 'tool_use', id: 'toolu_x', name: 'Read', input: { file_path: '/a' } },
        ],
        'asst-multi',
      ),
    );
    expect(next.events.map((e) => e.kind)).toEqual([
      'thinking',
      'text',
      'tool',
    ]);
  });
});

/* ── tool_result fold ────────────────────────────────────────────── */

describe('reduce — tool_result fold', () => {
  function withRunningTool(): {
    state: ReturnType<typeof reduce>;
    toolUseId: string;
  } {
    const toolUseId = 'toolu_fold';
    const state = reduce(
      initialState,
      asst([
        {
          type: 'tool_use',
          id: toolUseId,
          name: 'Read',
          input: { file_path: '/x' },
        },
      ]),
    );
    return { state, toolUseId };
  }

  it('folds a successful tool_result into the originating card', () => {
    const { state, toolUseId } = withRunningTool();
    const next = reduce(
      state,
      user([
        {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: 'file contents here',
          is_error: false,
        },
      ]),
    );
    expect(next.events.length).toBe(1);
    const ev = next.events[0] as ToolCardEvent;
    expect(ev.status).toBe('done');
    expect(ev.snippet).toBe('file contents here');
  });

  it('marks the card as error when is_error is true', () => {
    const { state, toolUseId } = withRunningTool();
    const next = reduce(
      state,
      user([
        {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: 'permission denied',
          is_error: true,
        },
      ]),
    );
    const ev = next.events[0] as ToolCardEvent;
    expect(ev.status).toBe('error');
    expect(ev.snippet).toBe('permission denied');
  });

  it('extracts text from array-shaped tool_result content', () => {
    const { state, toolUseId } = withRunningTool();
    const next = reduce(
      state,
      user([
        {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: [
            { type: 'text', text: 'line 1' },
            { type: 'text', text: 'line 2' },
          ],
        },
      ]),
    );
    const ev = next.events[0] as ToolCardEvent;
    expect(ev.snippet).toBe('line 1\nline 2');
  });

  it('keeps the existing snippet when content stringifies to empty', () => {
    const { state, toolUseId } = withRunningTool();
    const seeded = {
      ...state,
      events: state.events.map((e) =>
        e.kind === 'tool' ? { ...e, snippet: 'previous' } : e,
      ),
    };
    const next = reduce(
      seeded,
      user([
        {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: [],
        },
      ]),
    );
    const ev = next.events[0] as ToolCardEvent;
    expect(ev.snippet).toBe('previous');
  });

  it('ignores tool_result frames without a matching tool_use_id', () => {
    const { state } = withRunningTool();
    const next = reduce(
      state,
      user([
        {
          type: 'tool_result',
          tool_use_id: 'unknown_id',
          content: 'orphan',
        },
      ]),
    );
    expect(next).toBe(state);
  });

  it('stamps elapsedMs on tool fold using the captured start timestamp', () => {
    /* tool_use sets a startedAt; tool_result computes the delta.
     * We override Date.now temporarily so the test is deterministic. */
    const realNow = Date.now;
    let t = 1_000_000;
    spyOn(Date, 'now').and.callFake(() => t);
    try {
      const state = reduce(
        initialState,
        asst([
          {
            type: 'tool_use',
            id: 'toolu_t',
            name: 'Read',
            input: { file_path: '/x' },
          },
        ]),
      );
      t += 250; /* 250 ms passes between tool_use and tool_result */
      const next = reduce(
        state,
        user([
          { type: 'tool_result', tool_use_id: 'toolu_t', content: 'ok' },
        ]),
      );
      const ev = next.events[0] as ToolCardEvent;
      expect(ev.elapsedMs).toBe(250);
    } finally {
      Date.now = realNow;
    }
  });

  it('does not grow a separate result entry alongside the call', () => {
    const { state, toolUseId } = withRunningTool();
    const next = reduce(
      state,
      user([
        {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: 'ok',
        },
      ]),
    );
    expect(next.events.length).toBe(1);
  });
});

/* ── result ──────────────────────────────────────────────────────── */

describe('reduce — result', () => {
  it('appends a result event with cost and tokens', () => {
    const next = reduce(initialState, result());
    const ev = next.events[next.events.length - 1];
    if (ev.kind === 'result') {
      expect(ev.body).toBe('final answer');
      expect(ev.costUsd).toBe(0.012);
      expect(ev.tokensIn).toBe(100);
      expect(ev.tokensOut).toBe(50);
    } else {
      fail('expected result event');
    }
  });

  it('finalizes streaming text in prior events', () => {
    const seeded = reduce(
      initialState,
      asst([{ type: 'text', text: 'streaming...' }]),
    );
    const next = reduce(seeded, result());
    const text = next.events.find((e) => e.kind === 'text');
    if (text && text.kind === 'text') {
      expect(text.streaming).toBeFalse();
    } else {
      fail('expected text event present');
    }
  });

  it('fills header cost / tokens / duration', () => {
    const next = reduce(initialState, result());
    expect(next.header.durationMs).toBe(1000);
    expect(next.header.costUsd).toBe(0.012);
    expect(next.header.tokensIn).toBe(100);
    expect(next.header.tokensOut).toBe(50);
    expect(next.header.cacheTokens).toBe(200);
    expect(next.header.status).toBe('done');
  });

  it('preserves aborted status when result arrives after an abort', () => {
    const aborted = reduce(initialState, status('aborted'));
    const next = reduce(aborted, result());
    expect(next.header.status).toBe('aborted');
  });
});

/* ── question ────────────────────────────────────────────────────── */

describe('reduce — question', () => {
  it('appends a question event with resolved=false by default', () => {
    const next = reduce(initialState, question());
    const ev = next.events[0];
    if (ev.kind === 'question') {
      expect(ev.resolved).toBeFalse();
      expect(ev.payload[0].question).toBe('Continue?');
    } else {
      fail('expected question event');
    }
  });

  it('threads through resolved + answers when present', () => {
    const next = reduce(
      initialState,
      question({
        resolved: true,
        answers: { 'Continue?': { selected: ['Yes'] } },
      }),
    );
    const ev = next.events[0];
    if (ev.kind === 'question') {
      expect(ev.resolved).toBeTrue();
      expect(ev.answers?.['Continue?'].selected).toEqual(['Yes']);
    } else {
      fail('expected question event');
    }
  });
});

/* ── answer fold ─────────────────────────────────────────────────── */

describe('reduce — answer fold', () => {
  it('resolves a matching question event with a single-select pick', () => {
    let state = reduce(initialState, question());
    state = reduce(state, {
      type: 'answer',
      id: 'q-1',
      answer: { answers: { 'Continue?': 'Yes' } },
    });
    const ev = state.events[0];
    if (ev.kind === 'question') {
      expect(ev.resolved).toBeTrue();
      expect(ev.answers?.['Continue?'].selected).toEqual(['Yes']);
      expect(ev.answers?.['Continue?'].typedText).toBeUndefined();
    } else {
      fail('expected question event');
    }
  });

  it('treats a non-option string as typed text', () => {
    let state = reduce(initialState, question());
    state = reduce(state, {
      type: 'answer',
      id: 'q-1',
      answer: { answers: { 'Continue?': 'maybe later' } },
    });
    const ev = state.events[0];
    if (ev.kind === 'question') {
      expect(ev.answers?.['Continue?'].selected).toBeNull();
      expect(ev.answers?.['Continue?'].typedText).toBe('maybe later');
    } else {
      fail('expected question event');
    }
  });

  it('splits a multi-select array into selected + typed-text tail', () => {
    const multiQuestion: QuestionFrame = {
      type: 'question',
      id: 'q-multi',
      payload: [
        {
          question: 'Pick?',
          header: 'pick',
          multiSelect: true,
          options: [
            { label: 'A', description: '' },
            { label: 'B', description: '' },
          ],
        },
      ],
      resolved: false,
    };
    let state = reduce(initialState, multiQuestion);
    state = reduce(state, {
      type: 'answer',
      id: 'q-multi',
      answer: { answers: { 'Pick?': ['A', 'extra typed'] } },
    });
    const ev = state.events[0];
    if (ev.kind === 'question') {
      expect(ev.answers?.['Pick?'].selected).toEqual(['A']);
      expect(ev.answers?.['Pick?'].typedText).toBe('extra typed');
    } else {
      fail('expected question event');
    }
  });

  it('marks the answer as cancelled when AskUserOutput.cancelled is true', () => {
    let state = reduce(initialState, question());
    state = reduce(state, {
      type: 'answer',
      id: 'q-1',
      answer: { answers: {}, cancelled: true },
    });
    const ev = state.events[0];
    if (ev.kind === 'question') {
      expect(ev.resolved).toBeTrue();
      expect(ev.answers?.['Continue?'].cancelled).toBeTrue();
      expect(ev.answers?.['Continue?'].selected).toBeNull();
    } else {
      fail('expected question event');
    }
  });

  it('drops answer frames whose question is unknown', () => {
    const state = reduce(initialState, {
      type: 'answer',
      id: 'q-orphan',
      answer: { answers: { 'Anything?': 'lost' } },
    });
    expect(state.events.length).toBe(0);
  });
});

/* ── status ──────────────────────────────────────────────────────── */

describe('reduce — status', () => {
  it('updates header.status to spawned without appending a terminal event', () => {
    const next = reduce(initialState, status('spawned'));
    expect(next.header.status).toBe('spawned');
    expect(next.events.length).toBe(0);
  });

  it('updates header.status to done without appending a terminal event', () => {
    const next = reduce(initialState, status('done'));
    expect(next.header.status).toBe('done');
    expect(next.events.length).toBe(0);
  });

  it('appends a terminal event for aborted with default message', () => {
    const next = reduce(initialState, status('aborted'));
    expect(next.header.status).toBe('aborted');
    const ev = next.events[next.events.length - 1];
    if (ev.kind === 'terminal') {
      expect(ev.status).toBe('aborted');
      expect(ev.message).toContain('aborted');
    } else {
      fail('expected terminal event');
    }
  });

  it('appends a terminal event for timeout', () => {
    const next = reduce(initialState, status('timeout'));
    const ev = next.events[next.events.length - 1];
    if (ev.kind === 'terminal') {
      expect(ev.status).toBe('timeout');
      expect(ev.message).toContain('wall clock');
    } else {
      fail('expected terminal event');
    }
  });

  it('appends a terminal event for error with exit code', () => {
    const next = reduce(initialState, status('error', { exitCode: 137 }));
    const ev = next.events[next.events.length - 1];
    if (ev.kind === 'terminal') {
      expect(ev.message).toContain('137');
    } else {
      fail('expected terminal event');
    }
  });

  it('uses an explicit message when one is supplied', () => {
    const next = reduce(
      initialState,
      status('error', { message: 'boom: socket reset' }),
    );
    const ev = next.events[next.events.length - 1];
    if (ev.kind === 'terminal') {
      expect(ev.message).toBe('boom: socket reset');
    } else {
      fail('expected terminal event');
    }
  });
});

/* ── reduceMany — full streams ───────────────────────────────────── */

describe('reduceMany — multi-frame streams', () => {
  it('replays a typical assistant→tool→tool_result→result sequence', () => {
    const frames: readonly StreamFrame[] = [
      sysInit(),
      asst([{ type: 'text', text: 'reading file' }], 'asst-1'),
      asst(
        [
          {
            type: 'tool_use',
            id: 'toolu_a',
            name: 'Read',
            input: { file_path: '/repo/file.ts' },
          },
        ],
        'asst-2',
      ),
      user([
        {
          type: 'tool_result',
          tool_use_id: 'toolu_a',
          content: '...file contents...',
        },
      ]),
      asst([{ type: 'text', text: 'all done' }], 'asst-3'),
      result(),
    ];
    const final = reduceMany(initialState, frames);
    expect(final.events.map((e) => e.kind)).toEqual([
      'text',
      'tool',
      'text',
      'result',
    ]);
    const tool = final.events[1] as ToolCardEvent;
    expect(tool.status).toBe('done');
    expect(tool.snippet).toBe('...file contents...');
    expect(final.header.status).toBe('done');
    const firstText = final.events[0];
    if (firstText.kind === 'text') {
      expect(firstText.streaming).toBeFalse();
    }
  });

  it('handles an aborted run cleanly', () => {
    const frames: readonly StreamFrame[] = [
      sysInit(),
      asst([{ type: 'text', text: 'starting' }]),
      status('aborted', { message: 'user pressed stop' }),
    ];
    const final = reduceMany(initialState, frames);
    expect(final.header.status).toBe('aborted');
    const last = final.events[final.events.length - 1];
    if (last.kind === 'terminal') {
      expect(last.status).toBe('aborted');
      expect(last.message).toBe('user pressed stop');
    } else {
      fail('expected terminal event');
    }
  });

  it('threads questions through alongside other events', () => {
    const frames: readonly StreamFrame[] = [
      sysInit(),
      asst([{ type: 'text', text: 'thinking' }]),
      question(),
      asst([{ type: 'text', text: 'continuing' }]),
    ];
    const final = reduceMany(initialState, frames);
    expect(final.events.map((e) => e.kind)).toEqual([
      'text',
      'question',
      'text',
    ]);
  });
});
