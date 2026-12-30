// Appearance preference: Light, Dark or the system's, chosen in Settings.
// Applied as <html data-theme="light|dark">, which index.css keys its dark
// token block on. Stored in localStorage so the choice survives reloads, and
// applied at import time from main.tsx so the first paint already has the
// right colors. Until someone picks, the app is Light (not the system's).

export type ThemePref = "light" | "dark" | "system";

const KEY = "oplanner:theme";
const EVENT = "oplanner:theme-change";

const systemDark = () => window.matchMedia?.("(prefers-color-scheme: dark)");

/** The saved choice, else Light. */
export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    // Storage blocked (private mode): fall back to the default.
  }
  return "light";
}

function apply(pref: ThemePref) {
  document.documentElement.dataset.theme = pref === "system" ? (systemDark()?.matches ? "dark" : "light") : pref;
}

export function setThemePref(pref: ThemePref) {
  try {
    localStorage.setItem(KEY, pref);
  } catch {
    // Not persisted, but still applied for this session.
  }
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  };
  // Ease the brightness change with a cross-fade instead of a hard cut.
  if (doc.startViewTransition && !reduce) doc.startViewTransition(() => apply(pref));
  else apply(pref);
  window.dispatchEvent(new Event(EVENT));
}

/** Subscribe to the preference changing. */
export function subscribeTheme(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => {
    window.removeEventListener(EVENT, cb);
  };
}

// Always set data-theme, so a dark system can't switch the app to dark by
// itself (index.css's system-dark block only applies without it).
if (typeof document !== "undefined") {
  apply(getThemePref());
  systemDark()?.addEventListener?.("change", () => {
    if (getThemePref() === "system") apply("system");
  });
}
