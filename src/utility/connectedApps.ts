// The apps Settings offers. The server knows the same ones (server/oauth.ts).
export const ADDRESS = "https://oplanner-one.vercel.app/api/mcp";

export interface AppSetup {
  id: "claude" | "chatgpt";
  name: string;
  // Under the name, until it's connected.
  about?: string;
  // Where Connect goes.
  open: string;
  // What to do there, for an app that can't be sent the address.
  steps?: string;
}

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
  },
  {
    id: "chatgpt",
    name: "ChatGPT",
    about: "Business, Enterprise or Edu plan",
    open: "https://chatgpt.com/plugins",
    steps: "Press the plus, choose Add custom MCP server and paste it",
  },
];
