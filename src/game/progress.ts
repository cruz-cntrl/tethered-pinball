// Saved progress: which machines are unlocked and the best score on each. Stored in localStorage when it is
// available; private browsing or blocked storage falls back to memory, so the game always runs.

export interface Progress {
  /** Beating the Warden on Ravenmoor Signal unlocks Halcyon Signal Station. */
  wardenDefeated: boolean;
  /** The Mother Transmitter destroyed on Halcyon Signal Station. */
  motherDestroyed: boolean;
  best: Record<string, number>;
  /**
   * Campaign log per machine: objectives completed so far, kept between games until that machine's boss is
   * beaten (Ravenmoor: missions; Halcyon: pylons and keypad digits).
   */
  campaign: Record<string, CampaignLog>;
}

export interface CampaignLog {
  done: string[];
  digits?: number;
}

/** Minimal storage interface so tests can pass an in-memory store. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'tethered-pinball:progress:v1';

const memory = new Map<string, string>();
const memoryStore: KeyValueStore = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => void memory.set(k, v),
};

function defaultStore(): KeyValueStore {
  try {
    const ls = (globalThis as { localStorage?: KeyValueStore }).localStorage;
    if (!ls) return memoryStore;
    ls.setItem(`${KEY}:probe`, '1');
    return ls;
  } catch {
    return memoryStore;
  }
}

export function loadProgress(store: KeyValueStore = defaultStore()): Progress {
  const fresh: Progress = { wardenDefeated: false, motherDestroyed: false, best: {}, campaign: {} };
  try {
    const raw = store.getItem(KEY);
    if (!raw) return fresh;
    const p = JSON.parse(raw) as Partial<Progress>;
    return {
      wardenDefeated: p.wardenDefeated === true,
      motherDestroyed: p.motherDestroyed === true,
      best: typeof p.best === 'object' && p.best ? { ...p.best } : {},
      campaign: cleanCampaign(p.campaign),
    };
  } catch {
    return fresh;
  }
}

function cleanCampaign(raw: unknown): Record<string, CampaignLog> {
  const out: Record<string, CampaignLog> = {};
  if (typeof raw !== 'object' || !raw) return out;
  for (const [table, log] of Object.entries(raw as Record<string, Partial<CampaignLog>>)) {
    if (!log || !Array.isArray(log.done)) continue;
    out[table] = {
      done: log.done.filter((x): x is string => typeof x === 'string'),
      digits: typeof log.digits === 'number' ? Math.max(0, Math.min(4, Math.floor(log.digits))) : undefined,
    };
  }
  return out;
}

export function saveProgress(p: Progress, store: KeyValueStore = defaultStore()): void {
  try {
    store.setItem(KEY, JSON.stringify(p));
  } catch {
    // Storage full or blocked: progress lives for this session only.
  }
}
