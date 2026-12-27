export type DefaultLayout = "grid" | "list";
export type DefaultSort = "modified" | "name" | "status";

export type Preferences = {
  defaultLayout: DefaultLayout;
  defaultSort: DefaultSort;
};

const PREFS_KEY = "mind.preview.prefs.v1";

const DEFAULTS: Preferences = {
  defaultLayout: "grid",
  defaultSort: "modified",
};

type PrefStore = Record<string, Partial<Preferences>>;

function readStore(): PrefStore {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as PrefStore) : {};
  } catch {
    return {};
  }
}

export function loadPreferences(userId: string): Preferences {
  if (!userId) return { ...DEFAULTS };
  const stored = readStore()[userId];
  if (!stored) return { ...DEFAULTS };
  return {
    defaultLayout:
      stored.defaultLayout === "list" || stored.defaultLayout === "grid"
        ? stored.defaultLayout
        : DEFAULTS.defaultLayout,
    defaultSort:
      stored.defaultSort === "name" ||
      stored.defaultSort === "status" ||
      stored.defaultSort === "modified"
        ? stored.defaultSort
        : DEFAULTS.defaultSort,
  };
}

export function savePreferences(
  userId: string,
  patch: Partial<Preferences>,
): Preferences {
  const current = loadPreferences(userId);
  const next: Preferences = { ...current, ...patch };
  if (typeof window === "undefined" || !userId) return next;
  try {
    const store = readStore();
    store[userId] = next;
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(store));
  } catch {
    // Preferences are optional; keep the in-memory value when storage is blocked.
  }
  return next;
}
