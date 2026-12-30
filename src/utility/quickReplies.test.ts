import { describe, expect, it } from "vitest";
import { splitQuickReplies } from "./quickReplies";

describe("splitQuickReplies", () => {
  it("turns the last line into buttons", () => {
    expect(splitQuickReplies("When are you free?\n[[Evenings | Weekend]]")).toEqual({
      text: "When are you free?",
      groups: [{ options: ["Evenings", "Weekend"] }],
    });
  });

  it("reads one labeled line per question", () => {
    const { text, groups } = splitQuickReplies("1. Days?\n2. Length?\n[[Days: Evenings | Weekend]]\n[[Length: 1h | 2h]]");
    expect(text).toBe("1. Days?\n2. Length?");
    expect(groups).toEqual([
      { label: "Days", options: ["Evenings", "Weekend"] },
      { label: "Length", options: ["1h", "2h"] },
    ]);
  });

  it("leaves other text as is", () => {
    expect(splitQuickReplies("No question here.")).toEqual({ text: "No question here.", groups: [] });
  });
});
