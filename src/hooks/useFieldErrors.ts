import { useState } from "react";

// What's wrong with each field, keyed by the field's element id.
type Problems = Record<string, string | false | null | undefined>;

// Something that lies over the field (a message, a show-password button) has to
// move with it: data-nudge on their wrapper moves them as one.
const nudge = (field: HTMLElement) => {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const el = field.closest<HTMLElement>("[data-nudge]") ?? field;
  el.animate?.({ translate: ["0", "-5px", "4px", "-2px", "0"] }, { duration: 300, easing: "ease-out" });
};

// When to say a field is wrong: after leaving it, or on a save that can't go
// through. Never while it's first being typed. Once said, it clears the
// moment the field is right.
export function useFieldErrors(problems: Problems, resetOn?: unknown) {
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [lastReset, setLastReset] = useState(resetOn);
  if (lastReset !== resetOn) {
    setLastReset(resetOn);
    setShown({});
  }

  return {
    errorOf: (id: string): string | undefined => (shown[id] && problems[id]) || undefined,
    show: (id: string) => setShown((s) => ({ ...s, [id]: true })),
    // For a save: true when nothing is wrong. Otherwise points at what is,
    // and puts the cursor in the first one.
    check: (): boolean => {
      const bad = Object.keys(problems).filter((id) => problems[id]);
      if (!bad.length) return true;
      setShown((s) => ({ ...s, ...Object.fromEntries(bad.map((id) => [id, true])) }));
      const fields = bad.map((id) => document.getElementById(id)).filter((el) => el !== null);
      fields.forEach(nudge);
      fields[0]?.focus();
      return false;
    },
  };
}
