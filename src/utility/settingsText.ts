// Small wording shared by the settings pages.
export const shortDay = (ms: number): string =>
  new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Something went wrong. Try again.");
