import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ConnectPage from "./ConnectPage";

const { state, api } = vi.hoisted(() => ({
  state: { user: null as { email: string } | null, loading: false, logout: vi.fn() },
  api: { whoIsAsking: vi.fn(), answerApp: vi.fn() },
}));
vi.mock("../firebase", () => ({ db: {}, auth: {}, requireUid: () => "u1" }));
vi.mock("../context/AuthContext", () => ({ useAuth: () => state }));
vi.mock("./AuthPanel", () => ({ default: () => <button>Continue with Google</button> }));
vi.mock("../services/connectedApps", async (original) => ({ ...(await original<object>()), ...api }));

beforeEach(() => {
  vi.resetAllMocks();
  state.user = { email: "me@example.com" };
});

describe("ConnectPage", () => {
  it("asks for a sign-in first, and says nothing about the app yet", () => {
    state.user = null;
    render(<ConnectPage />);
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
    expect(api.whoIsAsking).not.toHaveBeenCalled();
  });

  it("names the app and the account before allowing", async () => {
    api.whoIsAsking.mockResolvedValue({ name: "Claude" });
    render(<ConnectPage />);
    expect(await screen.findByRole("heading", { name: "Let Claude read your planner?" })).toBeInTheDocument();
    expect(screen.getByText("me@example.com")).toBeInTheDocument();
    expect(api.answerApp).not.toHaveBeenCalled();
  });

  it("offers no Allow for a link it doesn't trust", async () => {
    api.whoIsAsking.mockRejectedValue(new Error("OPlanner doesn't know the app that sent you here."));
    render(<ConnectPage />);
    expect(await screen.findByRole("alert")).toHaveTextContent("doesn't know the app");
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });

  it("lets an app write only when the student turns it on", async () => {
    api.whoIsAsking.mockResolvedValue({ name: "Claude" });
    api.answerApp.mockRejectedValue(new Error("Offline"));
    render(<ConnectPage />);
    const allow = await screen.findByRole("button", { name: "Allow" });
    fireEvent.click(allow);
    await screen.findByRole("alert");
    expect(api.answerApp).toHaveBeenLastCalledWith(expect.any(String), "allow", false);
    fireEvent.click(screen.getByRole("switch"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await screen.findByRole("alert");
    expect(api.answerApp).toHaveBeenLastCalledWith(expect.any(String), "deny", false);
    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    await screen.findByRole("alert");
    expect(api.answerApp).toHaveBeenLastCalledWith(expect.any(String), "allow", true);
  });
});
