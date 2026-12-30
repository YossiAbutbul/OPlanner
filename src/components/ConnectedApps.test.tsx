import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConnectedApps from "./ConnectedApps";

const api = vi.hoisted(() => ({
  lastConnectedApps: vi.fn(),
  listConnectedApps: vi.fn(),
  disconnectApp: vi.fn(),
}));
vi.mock("../services/connectedApps", () => api);
const writeText = vi.fn();
const ADDRESS = "https://oplanner-one.vercel.app/api/mcp";

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  api.lastConnectedApps.mockReturnValue(null);
  api.listConnectedApps.mockResolvedValue([]);
  api.disconnectApp.mockResolvedValue(undefined);
});

describe("ConnectedApps", () => {
  it("has its buttons in place, asleep, until it knows", async () => {
    render(<ConnectedApps />);
    expect(screen.getByRole("button", { name: "Connect Claude" })).toBeDisabled();
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Connect Claude" })).toBeEnabled());
    expect(screen.getByRole("button", { name: "Connect ChatGPT" })).toBeEnabled();
  });

  it("starts from the last known list, then corrects it", async () => {
    api.lastConnectedApps.mockReturnValue([{ id: "a1", app: "claude", createdAt: 0, lastUsedAt: null }]);
    render(<ConnectedApps />);
    expect(screen.getByRole("button", { name: "Remove Claude" })).toBeEnabled();
    expect(await screen.findByRole("button", { name: "Connect Claude" })).toBeInTheDocument();
  });

  it("opens Claude with the form filled in", async () => {
    render(<ConnectedApps />);
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Connect Claude" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Connect Claude" }));
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Press Confirm and add",
      "Press Connect",
      "Press Allow in OPlanner",
    ]);
    const link = new URL(screen.getByRole("link", { name: "Open Claude" }).getAttribute("href")!);
    expect(link.origin + link.pathname).toBe("https://claude.ai/customize/connectors");
    expect(Object.fromEntries(link.searchParams)).toEqual({
      modal: "add-custom-connector",
      connectorName: "OPlanner",
      connectorUrl: ADDRESS,
    });
  });

  it("shows ChatGPT's steps when asked", async () => {
    render(<ConnectedApps />);
    await vi.waitFor(() => expect(screen.getByRole("button", { name: "Connect ChatGPT" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Connect ChatGPT" }));
    fireEvent.click(screen.getByRole("button", { name: "Copy the address" }));
    expect(writeText).toHaveBeenCalledWith(ADDRESS);
    expect(screen.getByRole("link", { name: "Open ChatGPT" })).toBeInTheDocument();
  });

  it("still shows the steps when the list can't load", async () => {
    api.listConnectedApps.mockRejectedValue(new Error("Offline"));
    render(<ConnectedApps />);
    await screen.findByText("Offline");
    fireEvent.click(screen.getByRole("button", { name: "Connect Claude" }));
    expect(screen.getByRole("link", { name: "Open Claude" })).toBeInTheDocument();
  });

  it("notices an app allowed in another window, and disconnects it after asking", async () => {
    render(<ConnectedApps />);
    await screen.findByRole("button", { name: "Connect Claude" });
    api.listConnectedApps.mockResolvedValue([{ id: "a1", app: "claude", createdAt: 0, lastUsedAt: null }]);
    fireEvent.focus(window);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Claude" }));
    expect(api.disconnectApp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await vi.waitFor(() => expect(api.disconnectApp).toHaveBeenCalledWith("a1"));
    expect(await screen.findByRole("button", { name: "Connect Claude" })).toBeInTheDocument();
  });
});
