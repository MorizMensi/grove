import { mergeFreeform, splitOnDoubleNewline } from './freeform-split';

describe('splitOnDoubleNewline', () => {
  it('returns null when there is no double newline', () => {
    expect(splitOnDoubleNewline('one line')).toBeNull();
    expect(splitOnDoubleNewline('two\nlines')).toBeNull();
    expect(splitOnDoubleNewline('')).toBeNull();
  });

  it('splits on a single \\n\\n', () => {
    const result = splitOnDoubleNewline('above\n\nbelow');
    expect(result).toEqual({ above: 'above', below: 'below' });
  });

  it('collapses runs of blank lines into one split', () => {
    const result = splitOnDoubleNewline('above\n\n\n\nbelow');
    expect(result).toEqual({ above: 'above', below: 'below' });
  });

  it('absorbs trailing whitespace on the gap', () => {
    const result = splitOnDoubleNewline('above\n   \n   below');
    expect(result).toEqual({ above: 'above', below: 'below' });
  });

  it('keeps leading whitespace on the above half', () => {
    const result = splitOnDoubleNewline('  above\n\nbelow');
    expect(result).toEqual({ above: '  above', below: 'below' });
  });

  it('handles empty above (paste starting with blank lines)', () => {
    const result = splitOnDoubleNewline('\n\nbelow only');
    expect(result).toEqual({ above: '', below: 'below only' });
  });

  it('handles empty below (newline+newline at end)', () => {
    const result = splitOnDoubleNewline('above\n\n');
    expect(result).toEqual({ above: 'above', below: '' });
  });

  it('only splits at the first occurrence', () => {
    const result = splitOnDoubleNewline('one\n\ntwo\n\nthree');
    expect(result).toEqual({ above: 'one', below: 'two\n\nthree' });
  });
});

describe('mergeFreeform', () => {
  it('glues two non-empty halves with a single newline', () => {
    expect(mergeFreeform('first', 'second')).toEqual({
      body: 'first\nsecond',
      caretAt: 5,
    });
  });

  it('returns the non-empty half when one side is blank', () => {
    expect(mergeFreeform('', 'only')).toEqual({ body: 'only', caretAt: 0 });
    expect(mergeFreeform('only', '')).toEqual({ body: 'only', caretAt: 4 });
  });

  it('places the caret at the boundary so the typist resumes where they were', () => {
    const merged = mergeFreeform('hello world', 'continued');
    expect(merged.body).toBe('hello world\ncontinued');
    expect(merged.caretAt).toBe('hello world'.length);
  });
});
