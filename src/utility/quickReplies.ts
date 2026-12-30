export interface ReplyGroup {
  label?: string;
  options: string[];
}

const OPTIONS_LINE = /^\[\[([^\]\n]+)\]\]$/;

// Lines like "[[Days: Evenings | Weekend]]" at the end of a reply: buttons
// for the student's likely answers, one line per question asked. Returns
// the text without them.
export const splitQuickReplies = (text: string): { text: string; groups: ReplyGroup[] } => {
  const lines = text.trimEnd().split("\n");
  const groups: ReplyGroup[] = [];
  while (lines.length && OPTIONS_LINE.test(lines[lines.length - 1].trim())) {
    let body = OPTIONS_LINE.exec(lines.pop()!.trim())![1];
    let label: string | undefined;
    const colon = body.indexOf(":");
    if (colon > 0 && colon <= 24 && !body.slice(0, colon).includes("|")) {
      label = body.slice(0, colon).trim();
      body = body.slice(colon + 1);
    }
    const options = body
      .split("|")
      .map((r) => r.trim())
      .filter((r) => r.length > 0 && r.length <= 40)
      .slice(0, 5);
    if (options.length) groups.unshift({ ...(label ? { label } : {}), options });
  }
  if (!groups.length) return { text, groups: [] };
  return { text: lines.join("\n").trimEnd(), groups: groups.slice(0, 3) };
};
