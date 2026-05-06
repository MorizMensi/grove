import {
  bindingFromEvent,
  expandBindingForMatch,
  formatBindingForDisplay,
  hasCommandModifier,
  isCaptureField,
  isEditableTarget,
  keyFromCode,
  normalizeBinding,
  normalizeKey,
} from './binding-utils';

function ke(init: KeyboardEventInit & { code?: string }): KeyboardEvent {
  return new KeyboardEvent('keydown', init);
}

describe('binding-utils', () => {
  describe('keyFromCode', () => {
    it('maps KeyZ → Z', () => {
      expect(keyFromCode('KeyZ')).toBe('Z');
    });
    it('maps Digit3 → 3', () => {
      expect(keyFromCode('Digit3')).toBe('3');
    });
    it('maps punctuation codes', () => {
      expect(keyFromCode('Slash')).toBe('/');
      expect(keyFromCode('Comma')).toBe(',');
    });
    it('returns null for unknown codes', () => {
      expect(keyFromCode('Unknown')).toBeNull();
    });
  });

  describe('normalizeKey', () => {
    it('upper-cases single letters', () => {
      expect(normalizeKey('z')).toBe('Z');
    });
    it('preserves arrow keys', () => {
      expect(normalizeKey('ArrowUp')).toBe('ArrowUp');
    });
    it('renames Escape → Esc and space → Space', () => {
      expect(normalizeKey('Escape')).toBe('Esc');
      expect(normalizeKey(' ')).toBe('Space');
    });
    it('returns null for empty', () => {
      expect(normalizeKey('')).toBeNull();
    });
  });

  describe('normalizeBinding', () => {
    it('reorders modifiers into canonical sequence', () => {
      expect(normalizeBinding('Shift+Alt+Meta+Ctrl+K')).toBe(
        'Ctrl+Meta+Alt+Shift+K'
      );
    });
    it('upper-cases trailing letter', () => {
      expect(normalizeBinding('Alt+z')).toBe('Alt+Z');
    });
    it('returns empty for empty input', () => {
      expect(normalizeBinding('')).toBe('');
    });
  });

  describe('bindingFromEvent', () => {
    it('builds Alt+Z from a plain Alt+z event', () => {
      expect(
        bindingFromEvent(ke({ key: 'z', altKey: true, code: 'KeyZ' }))
      ).toBe('Alt+Z');
    });

    it('falls back to event.code for macOS Option dead-keys (Ω)', () => {
      // Option+Z on US/UK macOS produces `Ω`. We must still resolve to
      // `Alt+Z` so layout-independent shortcuts work.
      expect(
        bindingFromEvent(ke({ key: 'Ω', altKey: true, code: 'KeyZ' }))
      ).toBe('Alt+Z');
    });

    it('drops Shift when the resulting key is already a shifted symbol', () => {
      // `?` is shift+/ on US layouts; the literal `?` already conveys
      // that, so the binding string is just `?`, not `Shift+?`.
      expect(bindingFromEvent(ke({ key: '?', shiftKey: true }))).toBe('?');
      expect(bindingFromEvent(ke({ key: '!', shiftKey: true }))).toBe('!');
    });

    it('keeps Shift for letters, digits, and named keys', () => {
      expect(bindingFromEvent(ke({ key: 'Z', shiftKey: true, code: 'KeyZ' }))).toBe('Shift+Z');
      expect(bindingFromEvent(ke({ key: '1', shiftKey: true, code: 'Digit1' }))).toBe('Shift+1');
      expect(bindingFromEvent(ke({ key: 'F10', shiftKey: true }))).toBe('Shift+F10');
    });

    it('builds Meta+E for Cmd+E on macOS', () => {
      expect(
        bindingFromEvent(ke({ key: 'e', metaKey: true, code: 'KeyE' }))
      ).toBe('Meta+E');
    });

    it('builds Ctrl+E for Ctrl+E on other platforms', () => {
      expect(
        bindingFromEvent(ke({ key: 'e', ctrlKey: true, code: 'KeyE' }))
      ).toBe('Ctrl+E');
    });

    it('returns null for modifier-only events', () => {
      expect(bindingFromEvent(ke({ key: 'Shift', shiftKey: true }))).toBeNull();
      expect(bindingFromEvent(ke({ key: 'Control', ctrlKey: true }))).toBeNull();
      expect(bindingFromEvent(ke({ key: 'Meta', metaKey: true }))).toBeNull();
      expect(bindingFromEvent(ke({ key: 'Alt', altKey: true }))).toBeNull();
    });

    it('handles named keys (Backspace, Delete, F2, ArrowDown)', () => {
      expect(bindingFromEvent(ke({ key: 'Backspace' }))).toBe('Backspace');
      expect(bindingFromEvent(ke({ key: 'Delete' }))).toBe('Delete');
      expect(bindingFromEvent(ke({ key: 'F2' }))).toBe('F2');
      expect(bindingFromEvent(ke({ key: 'ArrowDown' }))).toBe('ArrowDown');
    });
  });

  describe('expandBindingForMatch', () => {
    it('expands Mod+E into both Meta+E and Ctrl+E', () => {
      expect(expandBindingForMatch('Mod+E')).toEqual(['Meta+E', 'Ctrl+E']);
    });
    it('returns the binding itself when no Mod is present', () => {
      expect(expandBindingForMatch('Alt+Z')).toEqual(['Alt+Z']);
    });
    it('returns empty for empty input', () => {
      expect(expandBindingForMatch('')).toEqual([]);
    });
  });

  describe('formatBindingForDisplay', () => {
    it('returns em-dash for empty', () => {
      expect(formatBindingForDisplay('', true)).toBe('—');
    });

    it('uses macOS glyphs on mac', () => {
      const out = formatBindingForDisplay('Meta+Alt+E', true);
      expect(out).toContain('bi-command');
      expect(out).toContain('bi-option');
    });

    it('uses generic glyphs off mac', () => {
      const out = formatBindingForDisplay('Meta+Alt+E', false);
      expect(out).toContain('bi-meta');
      expect(out).toContain('bi-alt');
    });

    it('renders Mod as the platform command modifier', () => {
      // mac → Meta glyph (Cmd); non-mac → text "Ctrl".
      expect(formatBindingForDisplay('Mod+E', true)).toContain('bi-command');
      expect(formatBindingForDisplay('Mod+E', false)).toContain('Ctrl');
    });
  });

  describe('isEditableTarget', () => {
    it('flags input, textarea, select', () => {
      expect(isEditableTarget(document.createElement('input'))).toBeTrue();
      expect(isEditableTarget(document.createElement('textarea'))).toBeTrue();
      expect(isEditableTarget(document.createElement('select'))).toBeTrue();
    });

    it('flags contenteditable hosts', () => {
      const div = document.createElement('div');
      div.contentEditable = 'true';
      expect(isEditableTarget(div)).toBeTrue();
    });

    it('does not flag plain elements', () => {
      expect(isEditableTarget(document.createElement('button'))).toBeFalse();
      expect(isEditableTarget(null)).toBeFalse();
    });

    it('flags elements opting in via data-capture-field', () => {
      const div = document.createElement('div');
      div.setAttribute('data-capture-field', '');
      expect(isEditableTarget(div)).toBeTrue();
    });
  });

  describe('isCaptureField', () => {
    it('flags only elements carrying data-capture-field', () => {
      const plain = document.createElement('div');
      const capture = document.createElement('div');
      capture.setAttribute('data-capture-field', '');
      expect(isCaptureField(plain)).toBeFalse();
      expect(isCaptureField(capture)).toBeTrue();
      expect(isCaptureField(document.createElement('input'))).toBeFalse();
      expect(isCaptureField(null)).toBeFalse();
    });
  });

  describe('hasCommandModifier', () => {
    it('returns true for Ctrl- or Meta-modified bindings', () => {
      expect(hasCommandModifier('Ctrl+K')).toBeTrue();
      expect(hasCommandModifier('Meta+E')).toBeTrue();
      expect(hasCommandModifier('Ctrl+Shift+P')).toBeTrue();
      expect(hasCommandModifier('Meta+Alt+B')).toBeTrue();
    });

    it('returns false for plain, Alt-only, or Shift-only bindings', () => {
      expect(hasCommandModifier('')).toBeFalse();
      expect(hasCommandModifier('?')).toBeFalse();
      expect(hasCommandModifier('Esc')).toBeFalse();
      expect(hasCommandModifier('Alt+Z')).toBeFalse();
      expect(hasCommandModifier('Shift+F10')).toBeFalse();
      expect(hasCommandModifier('Alt+Shift+K')).toBeFalse();
    });

    it('does not partial-match keys named like a modifier', () => {
      // A key literally named "Control" / "Metakey" shouldn't trip the
      // regex via substring match — \b boundaries enforce whole tokens.
      expect(hasCommandModifier('Metakey')).toBeFalse();
      expect(hasCommandModifier('CtrlX')).toBeFalse();
    });
  });
});
