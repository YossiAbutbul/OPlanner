// The apps Settings offers. The server knows the same ones (server/oauth.ts).
export const ADDRESS = "https://oplanner-one.vercel.app/api/mcp";

export interface AppSetup {
  id: "claude" | "chatgpt";
  name: string;
  // What it takes, said before the steps.
  needs?: string;
  // Where Connect goes.
  open: string;
  // The address has to be pasted there by hand.
  paste?: boolean;
  // What to do there.
  steps: string[];
}

export const appName = (id: string | undefined): string | null => APPS.find((a) => a.id === id)?.name ?? null;

export const APPS: AppSetup[] = [
  {
    id: "claude",
    name: "Claude",
    // Opens the form filled in: claude.com/docs/connectors/custom/remote-mcp
    open: `https://claude.ai/customize/connectors?${new URLSearchParams({
      modal: "add-custom-connector",
      connectorName: "OPlanner",
      connectorUrl: ADDRESS,
    })}`,
    // Claude adds it first, and signs in only on a second press.
    steps: ["Press Confirm and add", "Press Connect", "Press Allow in OPlanner"],
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    needs: "Needs a Business, Enterprise or Edu plan",
    open: "https://chatgpt.com/plugins",
    paste: true,
    steps: ["Press the plus, then Add custom MCP server", "Paste the address", "Press Allow in OPlanner"],
  },
];
