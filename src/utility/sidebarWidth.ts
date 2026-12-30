import { lsCache } from "../hooks/useLocalStorageCache";

// The widths someone dragged the sidebars to, kept on this device. Each is a
// CSS variable that index.css puts in place of the fluid default, so nothing
// has to render to apply it.

export type Side = "left" | "right";

// `share` is the most of the window it may take, as in index.css.
const LIMITS = {
  left: { min: 200, max: 360, share: 0.24 },
  right: { min: 240, max: 520, share: 0.28 },
};

// ":" and not ".", so signing out keeps it, like the theme.
const key = (side: Side) => `oplanner:sidebar-${side}`;
const cssVar = (side: Side) => `--sidebar-${side}-set`;

export const widthRange = (side: Side) => {
  const { min, max, share } = LIMITS[side];
  return { min, max: Math.max(min, Math.min(max, Math.floor(window.innerWidth * share))) };
};

/** Shows a width, held inside the limits, and returns it. null: the default. */
export const showWidth = (side: Side, px: number | null): number | null => {
  const { style } = document.documentElement;
  if (px === null) {
    style.removeProperty(cssVar(side));
    return null;
  }
  const { min, max } = widthRange(side);
  const width = Math.round(Math.min(max, Math.max(min, px)));
  style.setProperty(cssVar(side), `${width}px`);
  return width;
};

export const saveWidth = (side: Side, px: number | null) =>
  px === null ? lsCache.remove(key(side)) : lsCache.write(key(side), px);

// Before the first paint. Not held to this window's size: index.css does
// that, and the width comes back when the window grows.
for (const side of ["left", "right"] as const) {
  const saved = lsCache.read<unknown>(key(side));
  const { min, max } = LIMITS[side];
  if (typeof saved === "number" && saved >= min && saved <= max) {
    document.documentElement.style.setProperty(cssVar(side), `${saved}px`);
  }
}
