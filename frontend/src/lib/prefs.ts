import type { PriceAlert } from './alerts';
import type { IntervalId } from './types';

export interface Prefs {
  order?: string[];
  theme?: 'dark' | 'light';
  symbol?: string;
  interval?: IntervalId;
  alerts?: PriceAlert[];
  devOpen?: boolean;
}

const KEY = 'tradefeed.prefs.v1';

export function loadPrefs(): Prefs {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    const p = raw ? (JSON.parse(raw) as unknown) : null;
    return p && typeof p === 'object' ? (p as Prefs) : {};
  } catch {
    return {}; // corrupted / blocked storage must never break the app
  }
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch { /* quota / private mode */ }
}
