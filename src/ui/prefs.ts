// Per-device preferences (not game progress). Storage can be unavailable (private browsing): fall back to defaults.
const KEY = 'tethered-pinball:prefs:v1';

export interface Prefs {
  muted: boolean;
}

export function loadPrefs(): Prefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    return { muted: p.muted === true };
  } catch {
    return { muted: false };
  }
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Not saved this session.
  }
}
