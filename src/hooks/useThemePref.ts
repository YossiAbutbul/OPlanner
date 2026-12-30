import { useSyncExternalStore } from "react";
import { getThemePref, setThemePref, subscribeTheme, type ThemePref } from "../utility/theme";

// React-bound view of the appearance preference (Light / Dark / System).
export function useThemePref(): [ThemePref, (next: ThemePref) => void] {
  const pref = useSyncExternalStore(subscribeTheme, getThemePref, () => "light" as const);
  return [pref, setThemePref];
}
