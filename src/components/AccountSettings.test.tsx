import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AccountSettings from "./AccountSettings";
import PasswordSettings from "./PasswordSettings";

const { rename, exportData, changePassword } = vi.hoisted(() => ({
  rename: vi.fn(),
  exportData: vi.fn(),
  changePassword: vi.fn(),
}));
vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ rename }) }));
vi.mock("../services/exportData", () => ({ exportData }));
vi.mock("../services/account", () => ({ usesPassword: () => true, changePassword }));

beforeEach(() => vi.resetAllMocks());

const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

describe("AccountSettings", () => {
  const show = () => render(<AccountSettings name="Dana" email="d@x.test" onDelete={() => {}} />);

  it("saves a changed name, trimmed, and refuses an empty one", async () => {
    show();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    type("Name", "  ");
    press("Save");
    expect(await screen.findByText("Enter a name")).toBeInTheDocument();
    expect(rename).not.toHaveBeenCalled();
    fireEvent.change(document.getElementById("account-name")!, { target: { value: " Dana L " } });
    press("Save");
    await waitFor(() => expect(rename).toHaveBeenCalledWith("Dana L"));
  });

  it("says when the export failed", async () => {
    exportData.mockRejectedValue(new Error("You're offline."));
    show();
    press("Export");
    expect(await screen.findByRole("alert")).toHaveTextContent("You're offline.");
  });
});

describe("PasswordSettings", () => {
  const fill = (now: string, next: string) => {
    fireEvent.change(document.getElementById("password-now")!, { target: { value: now } });
    fireEvent.change(document.getElementById("password-next")!, { target: { value: next } });
    press("Save password");
  };

  it("checks both fields before asking, and shows a refusal", async () => {
    render(<PasswordSettings />);
    press("Change…");
    fill("old-one", "abc");
    expect(await screen.findByText("At least 6 characters")).toBeInTheDocument();
    expect(changePassword).not.toHaveBeenCalled();
    changePassword.mockRejectedValueOnce(new Error("Wrong password"));
    fill("old-one", "new-one");
    expect(await screen.findByText("Wrong password")).toBeInTheDocument();
    fill("older-one", "new-one");
    expect(await screen.findByText(/^Changed/)).toBeInTheDocument();
    expect(changePassword).toHaveBeenLastCalledWith("older-one", "new-one");
  });
});
