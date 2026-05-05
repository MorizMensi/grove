/**
 * Tiny localStorage helpers for the chat surface stores.
 *
 * Mirrors the safety pattern used by ThemeService: silent failure on
 * missing / quota-exhausted / private-mode storage so the surface
 * remains functional even when persistence isn't available (Karma
 * tests, SSR, hardened browsers).
 *
 * Keys are versioned (`grove.chat.<thing>.v1`) so a future schema
 * migration can bump the suffix without colliding with old data.
 */

export function readStorage(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined'
      ? localStorage.getItem(key)
      : null;
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    }
  } catch {
    /* quota / private mode — ignore */
  }
}

export function removeStorage(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    }
  } catch {
    /* ignore */
  }
}

export function readJson<T>(key: string, fallback: T): T {
  const raw = readStorage(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson<T>(key: string, value: T): void {
  writeStorage(key, JSON.stringify(value));
}
