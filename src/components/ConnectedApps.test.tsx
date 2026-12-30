import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConnectedApps from "./ConnectedApps";

const api = vi.hoisted(() => ({ listConnectedApps: vi.fn(), disconnectApp: vi.fn() }));
vi.mock("../services/connectedApps", () => api);
const writeText = vi.fn();
const ADDRESS = "https://oplanner-one.vercel.app/api/mcp";

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  api.listConnectedApps.mockResolvedValue([]);
  api.disconnectApp.mockResolvedValue(undefined);
});

describe("ConnectedApps", () => {
  it("opens Claude with the form filled in", async () => {
    render(<ConnectedApps />);
    const link = new URL((await screen.findByRole("link", { name: "Connect Claude" })).getAttribute("href")!);
    expect(link.origin + link.pathname).toBe("https://claude.ai/customize/connectors");
    expect(Object.fromEntries(link.searchParams)).toEqual({
      modal: "add-custom-connector",
      connectorName: "OPlanner",
      connectorUrl: ADDRESS,
    });
  });

  it("shows ChatGPT's steps when asked", async () => {
    render(<ConnectedApps />);
    fireEvent.click(await screen.findByRole("button", { name: "Connect ChatGPT" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy the address" }));
    expect(writeText).toHaveBeenCalledWith(ADDRESS);
    expect(screen.getByRole("link", { name: "Open ChatGPT" })).toBeInTheDocument();
  });

  it("notices an app allowed in another window, and disconnects it after asking", async () => {
    render(<ConnectedApps />);
    await screen.findByRole("link", { name: "Connect Claude" });
    api.listConnectedApps.mockResolvedValue([{ id: "a1", app: "claude", createdAt: 0, lastUsedAt: null }]);
    fireEvent.focus(window);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Claude" }));
    expect(api.disconnectApp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await vi.waitFor(() => expect(api.disconnectApp).toHaveBeenCalledWith("a1"));
    expect(await screen.findByRole("link", { name: "Connect Claude" })).toBeInTheDocument();
  });
});
