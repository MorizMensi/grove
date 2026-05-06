import type { PlacedBlock, Role } from '@shared/types/chat';

import { assemblePrompt } from './assemble-prompt';

function placed(body: string, partial: Partial<PlacedBlock> = {}): PlacedBlock {
  return {
    instanceId: 'p-1',
    sourceId: null,
    category: null,
    label: null,
    body,
    ...partial,
  };
}

const planRole: Role = {
  id: 'plan',
  label: 'Plan',
  prefix: '/everything-claude-code:plan',
  mode: 'plan',
  allowedTools: ['Read', 'Grep'],
  builtin: true,
};

describe('assemblePrompt', () => {
  it('returns the empty string when role, blocks, and tail are all empty', () => {
    expect(assemblePrompt(null, [], '')).toBe('');
  });

  it('emits role prefix only when blocks and tail are empty', () => {
    expect(assemblePrompt(planRole, [], '')).toBe(
      '/everything-claude-code:plan',
    );
  });

  it('drops the role separator when role.prefix is empty', () => {
    const empty: Role = { ...planRole, prefix: '' };
    expect(assemblePrompt(empty, [placed('hello')], '')).toBe('hello');
  });

  it('emits a single block body when role and tail are empty', () => {
    expect(assemblePrompt(null, [placed('do the thing')], '')).toBe(
      'do the thing',
    );
  });

  it('joins multiple blocks with a single blank line', () => {
    expect(
      assemblePrompt(null, [placed('one'), placed('two'), placed('three')], ''),
    ).toBe('one\n\ntwo\n\nthree');
  });

  it('combines role + blocks + tail with the spec separator', () => {
    expect(
      assemblePrompt(
        planRole,
        [placed('block-one'), placed('block-two')],
        'free-form trailing thought',
      ),
    ).toBe(
      '/everything-claude-code:plan\n\nblock-one\n\nblock-two\n\nfree-form trailing thought',
    );
  });

  it('filters out blocks whose body trims to empty', () => {
    expect(
      assemblePrompt(
        null,
        [placed('keep'), placed('   '), placed(''), placed('also-keep')],
        '',
      ),
    ).toBe('keep\n\nalso-keep');
  });

  it('trims edge whitespace on every contributing piece', () => {
    expect(
      assemblePrompt(
        { ...planRole, prefix: '  /role-prefix  ' },
        [placed('  body with edges  ')],
        '   tail with edges   ',
      ),
    ).toBe('/role-prefix\n\nbody with edges\n\ntail with edges');
  });

  it('preserves internal blank lines inside a block body', () => {
    /* Spec §"Assembled prompt" line 1196: the free-form splitter has
     * already collapsed blank-line runs at typing time, so the
     * assembler must not collapse them again. */
    expect(
      assemblePrompt(null, [placed('line one\n\nline two')], ''),
    ).toBe('line one\n\nline two');
  });

  it('drops the tail separator when tail is whitespace-only', () => {
    expect(assemblePrompt(planRole, [placed('body')], '   ')).toBe(
      '/everything-claude-code:plan\n\nbody',
    );
  });

  it('handles role + tail with no blocks (smoke for empty canvas)', () => {
    expect(assemblePrompt(planRole, [], 'just a thought')).toBe(
      '/everything-claude-code:plan\n\njust a thought',
    );
  });
});
