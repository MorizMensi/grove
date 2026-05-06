/**
 * Pure helpers for normalizing keyboard events into stable binding
 * strings (`Ctrl+Meta+Alt+Shift+Key` order) and back into display form.
 *
 * Ported from ASEPR's ShortcutService. Kept side-effect-free so unit
 * tests don't need a DOM.
 */

const MODIFIERS = ['Mod', 'Ctrl', 'Meta', 'Alt', 'Shift'] as const;

/**
 * `Mod` is a platform-neutral pseudo-modifier (CodeMirror convention):
 * it stands in for Cmd on macOS and Ctrl elsewhere. Stored canonically
 * as `Mod+X`; expanded at match time via `expandBindingForMatch`.
 */

const CODE_TO_KEY: Record<string, string> = {
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
};

/**
 * Recover a printable key from `event.code` when the OS produced a
 * dead-key result (most notably macOS Option+letter, e.g. Option+Z → `Ω`).
 * Returns null for codes we don't have a sensible mapping for.
 */
export function keyFromCode(code: string): string | null {
  if (code.startsWith('Key') && code.length === 4) {
    return code.slice(3);
  }
  if (code.startsWith('Digit') && code.length === 6) {
    return code.slice(5);
  }
  return CODE_TO_KEY[code] ?? null;
}

/** Normalize a single key segment (the non-modifier part of a binding). */
export function normalizeKey(key: string): string | null {
  if (!key) {
    return null;
  }
  if (key === ' ') {
    return 'Space';
  }
  if (key === 'Escape') {
    return 'Esc';
  }
  // Modifier-key names that vary between event.key and our canonical
  // form. Map them so callers can detect and reject modifier-only events.
  if (key === 'Control') return 'Ctrl';
  if (key === 'OS') return 'Meta';
  if (key === 'Win') return 'Meta';
  if (key === 'Cmd') return 'Meta';
  if (key === 'Command') return 'Meta';
  if (key === 'Option') return 'Alt';
  if (key.startsWith('Arrow')) {
    return key;
  }
  if (key.length === 1) {
    return key.toUpperCase();
  }
  return key;
}

/**
 * Normalize a binding string into canonical form. Modifiers reordered to
 * `Ctrl+Meta+Alt+Shift+Key`. Empty input → empty string.
 */
export function normalizeBinding(binding: string): string {
  if (!binding) {
    return '';
  }
  const parts = binding
    .split('+')
    .map((part) => part.trim())
    .filter(Boolean);

  // Canonicalize modifier casing so 'shift+alt+k' resolves the same as
  // 'Shift+Alt+K'. Anything else is treated as the key segment.
  const modifierAliases: Record<string, (typeof MODIFIERS)[number]> = {
    mod: 'Mod',
    ctrl: 'Ctrl',
    control: 'Ctrl',
    meta: 'Meta',
    cmd: 'Meta',
    command: 'Meta',
    win: 'Meta',
    os: 'Meta',
    alt: 'Alt',
    option: 'Alt',
    shift: 'Shift',
  };

  const presentMods = new Set<(typeof MODIFIERS)[number]>();
  let keyPart: string | undefined;
  for (const part of parts) {
    const asMod = modifierAliases[part.toLowerCase()];
    if (asMod) {
      presentMods.add(asMod);
    } else if (keyPart === undefined) {
      keyPart = part;
    }
  }

  const ordered: string[] = [];
  for (const mod of MODIFIERS) {
    if (presentMods.has(mod)) {
      ordered.push(mod);
    }
  }
  if (keyPart) {
    ordered.push(normalizeKey(keyPart) ?? keyPart);
  }
  return ordered.join('+');
}

/**
 * macOS Option+<letter> often produces a non-Latin glyph (e.g. Option+Z
 * → `Ω`, Option+N → `˜`). Real-world events still carry the physical
 * `event.code`, but synthetic events (and a few exotic layouts) don't,
 * so we keep a small alias map as a fallback for the most common
 * Latin-letter Option results.
 */
const OPTION_GLYPH_TO_LETTER: Record<string, string> = {
  Ω: 'Z', ω: 'Z', '˜': 'N', '∫': 'B', '√': 'V', '∂': 'D', ƒ: 'F',
  '©': 'G', '˙': 'H', '∆': 'J', '˚': 'K', '¬': 'L', µ: 'M',
  ø: 'O', π: 'P', œ: 'Q', '®': 'R', ß: 'S', '†': 'T',
  '¨': 'U', '∑': 'W', '≈': 'X', '¥': 'Y', '¡': '1', '™': '2',
  '£': '3', '¢': '4', '∞': '5', '§': '6', '¶': '7', '•': '8',
  ª: '9', º: '0', å: 'A', ç: 'C', '´': 'E', î: 'I',
};

function getEventKey(event: KeyboardEvent): string {
  // Alt is held: prefer the physical code when present (this is how
  // real macOS Option events look). Falls back to a glyph-to-letter
  // alias map for synthetic events and the few layouts where `code`
  // is empty. Final fallback is the raw `event.key`.
  if (event.altKey) {
    const fromCode = keyFromCode(event.code);
    if (fromCode) return fromCode;
    const aliased = OPTION_GLYPH_TO_LETTER[event.key];
    if (aliased) return aliased;
  }
  return event.key;
}

/**
 * Build a canonical binding string from a `KeyboardEvent`. Returns null
 * when the event is purely a modifier (e.g. just Shift) so callers can
 * ignore it.
 */
export function bindingFromEvent(event: KeyboardEvent): string | null {
  const rawKey = getEventKey(event);
  const key = normalizeKey(rawKey);
  if (!key) {
    return null;
  }
  if (key === 'Ctrl' || key === 'Meta' || key === 'Alt' || key === 'Shift') {
    return null;
  }

  const parts: string[] = [];
  if (event.ctrlKey) parts.push('Ctrl');
  if (event.metaKey) parts.push('Meta');
  if (event.altKey) parts.push('Alt');
  // Drop Shift when the key character itself already encodes the shift
  // — e.g. `?` (shift+/), `!` (shift+1), `@` (shift+2). Without this,
  // `?` would arrive as `Shift+?` and a user-friendly binding string
  // like `?` would never match. Letters (Shift+Z), digits (Shift+1),
  // and named keys (Shift+F10, Shift+Enter) keep the modifier.
  const isShiftedSymbol =
    key.length === 1 && !/[A-Za-z0-9]/.test(key);
  if (event.shiftKey && !isShiftedSymbol) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

/**
 * Expand a stored binding into the set of event-derived bindings that
 * should match it. `Mod+X` resolves to both `Meta+X` (macOS) and
 * `Ctrl+X`. All other bindings expand to themselves.
 */
export function expandBindingForMatch(binding: string): readonly string[] {
  if (!binding) return [];
  if (!binding.includes('Mod')) return [binding];
  return [
    binding.replace(/\bMod\b/g, 'Meta'),
    binding.replace(/\bMod\b/g, 'Ctrl'),
  ];
}

/**
 * Pretty-print a binding for display. Replaces named keys with Bootstrap
 * Icons markup (matches ASEPR), and switches Alt/Meta glyphs on macOS.
 */
export function formatBindingForDisplay(binding: string, isMac: boolean): string {
  if (!binding) {
    return '—';
  }

  // `Mod` resolves at display time too: it's the user-visible name for
  // the platform's primary command modifier.
  let out = binding.replace(/\bMod\b/g, isMac ? 'Meta' : 'Ctrl');

  out = out
    .replace(/Shift/g, '<i class="bi bi-shift"></i>')
    .replace(/Delete/g, '<i class="bi bi-backspace-reverse"></i>')
    .replace(/Tab/g, '<i class="bi bi-indent"></i>')
    .replace(/Enter/g, '<i class="bi bi-arrow-return-left"></i>')
    .replace(/ArrowLeft/g, '<i class="bi bi-arrow-left-short"></i>')
    .replace(/ArrowRight/g, '<i class="bi bi-arrow-right-short"></i>')
    .replace(/ArrowUp/g, '<i class="bi bi-arrow-up-short"></i>')
    .replace(/ArrowDown/g, '<i class="bi bi-arrow-down-short"></i>')
    .replace(/Esc/g, '<i class="bi bi-escape"></i>')
    .replace(/CapsLock/g, '<i class="bi bi-capslock"></i>')
    .replace(/Backspace/g, '<i class="bi bi-backspace"></i>');

  if (isMac) {
    out = out
      .replace(/Alt/g, '<i class="bi bi-option"></i>')
      .replace(/Meta/g, '<i class="bi bi-command"></i>');
  } else {
    out = out
      .replace(/Alt/g, '<i class="bi bi-alt"></i>')
      .replace(/Meta/g, '<i class="bi bi-meta"></i>');
  }
  return out;
}

/**
 * True when the event target is a text-input surface where shortcuts
 * should not fire. Matches ASEPR's `shouldIgnoreEvent` and the existing
 * `?`-overlay check in `document-shell.component.ts`.
 *
 * Capture surfaces (`data-capture-field`) are reported via the separate
 * `isCaptureField` predicate — the dispatcher treats them as a
 * stricter, unconditional bail.
 */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  if (target.isContentEditable) {
    return true;
  }
  if (target.hasAttribute('data-capture-field')) {
    return true;
  }
  return false;
}

/**
 * True when the event target is a shortcut-capture surface (the
 * rebind faux-input). The global dispatcher must bail on these
 * unconditionally — even for `Mod+`/`Ctrl+`/`Meta+` keystrokes — so
 * the user can record `Mod+S` etc. as a binding without the
 * dispatcher claiming the keystroke first.
 */
export function isCaptureField(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) {
    return false;
  }
  return target.hasAttribute('data-capture-field');
}

/**
 * True when an event-derived binding string carries the platform
 * command modifier (`Ctrl` or `Meta`). Used by the dispatcher to let
 * `Mod+`-style shortcuts fire from inside editable targets while
 * still letting plain typing through.
 *
 * Note: read against the *event* binding (already concrete
 * `Ctrl+`/`Meta+`), not the stored binding — `Mod+X` therefore
 * participates without per-command flagging.
 */
export function hasCommandModifier(eventBinding: string): boolean {
  if (!eventBinding) return false;
  return /\b(?:Ctrl|Meta)\b/.test(eventBinding);
}
