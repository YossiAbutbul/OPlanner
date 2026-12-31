import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConnectedApps from "./ConnectedApps";

const api = vi.hoisted(() => ({
  lastConnectedApps: vi.fn(),
  listConnectedApps: vi.fn(),
  disconnectApp: vi.fn(),
  letAppWrite: vi.fn(),
  undoAppChange: vi.fn(),
}));
vi.mock("../services/connectedApps", () => api);
const writeText = vi.fn();
const ADDRESS = "https://oplanner-one.vercel.app/api/mcp";

const CLAUDE = { id: "a1", app: "claude", createdAt: 0, lastUsedAt: null, write: false };

beforeEach(() => {
  vi.resetAllMocks();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  api.lastConnectedApps.mockReturnValue(null);
  api.listConnectedApps.mockResolvedValue({ apps: [], changes: [] });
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
    api.listConnectedApps.mockResolvedValue({ apps: [CLAUDE], changes: [] });
    fireEvent.focus(window);
    fireEvent.click(await screen.findByRole("button", { name: "Remove Claude" }));
    expect(api.disconnectApp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await vi.waitFor(() => expect(api.disconnectApp).toHaveBeenCalledWith("a1"));
    expect(await screen.findByRole("button", { name: "Connect Claude" })).toBeInTheDocument();
  });

  it("lets an app write only by the switch, and turns it back if that fails", async () => {
    api.listConnectedApps.mockResolvedValue({ apps: [CLAUDE], changes: [] });
    api.letAppWrite.mockRejectedValueOnce(new Error("Offline"));
    render(<ConnectedApps />);
    const toggle = await screen.findByRole("switch", { name: /Can add tasks/ });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await screen.findByText("Offline");
    expect(toggle).not.toBeChecked();
    api.letAppWrite.mockResolvedValue(undefined);
    fireEvent.click(toggle);
    await vi.waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).toBeChecked();
    expect(api.letAppWrite).toHaveBeenLastCalledWith("a1", true);
  });

  it("shows that the changes are loading, only where an app is connected", async () => {
    let answer: (list: unknown) => void = () => {};
    api.listConnectedApps.mockReturnValue(new Promise((r) => (answer = r)));
    const { unmount } = render(<ConnectedApps />);
    expect(screen.queryByText("Recent changes")).not.toBeInTheDocument();
    unmount();
    api.lastConnectedApps.mockReturnValue([CLAUDE]);
    render(<ConnectedApps />);
    expect(screen.getByRole("status", { name: "Loading recent changes" })).toBeInTheDocument();
    answer({ apps: [CLAUDE], changes: [] });
    expect(await screen.findByText("No recent changes")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Loading recent changes" })).not.toBeInTheDocument();
  });

  it("stops loading the changes when the list can't load", async () => {
    api.lastConnectedApps.mockReturnValue([CLAUDE]);
    api.listConnectedApps.mockRejectedValue(new Error("Offline"));
    render(<ConnectedApps />);
    await screen.findByText("Offline");
    expect(screen.queryByText("Recent changes")).not.toBeInTheDocument();
  });

  it("lists what apps changed, and takes one back", async () => {
    const change = (n: number) => ({ id: `c${n}`, app: "claude", at: 0, kind: "added", names: [`Task ${n}`], course: null });
    // Still there after the app was disconnected.
    api.listConnectedApps.mockResolvedValue({ apps: [], changes: [1, 2, 3, 4, 5, 6].map(change) });
    api.undoAppChange.mockRejectedValueOnce(new Error("You've changed this task since")).mockResolvedValue({ undone: 1 });
    render(<ConnectedApps />);
    const undo = await screen.findByRole("button", { name: "Undo: Added Task 1" });
    expect(screen.queryByText("Task 6")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show all 6" }));
    expect(screen.getByText("Task 6")).toBeInTheDocument();
    fireEvent.click(undo);
    await screen.findByText("You've changed this task since");
    fireEvent.click(undo);
    await vi.waitFor(() => expect(screen.queryByText("Task 1")).not.toBeInTheDocument());
    expect(api.undoAppChange).toHaveBeenLastCalledWith("c1");
  });
});
