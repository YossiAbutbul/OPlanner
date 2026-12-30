import { act, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { expect, it } from "vitest";
import Linger from "./Linger";
import Modal from "./Modal";

const Dialog = ({ name, onClose }: { name: string; onClose: () => void }) => {
  const [draft, setDraft] = useState(name);
  return (
    <Modal isOpen onClose={onClose} title={name}>
      <input aria-label="Name" value={draft} onChange={(e) => setDraft(e.target.value)} />
    </Modal>
  );
};
const Page = ({ name }: { name: string | null }) => (
  <Linger>{name && <Dialog name={name} onClose={() => {}} />}</Linger>
);

it("keeps a dialog until it has left the screen, off its field at once", async () => {
  const { rerender } = render(<Page name="First" />);
  act(() => screen.getByLabelText("Name").focus());
  rerender(<Page name={null} />);
  expect(screen.getByText("First")).toBeTruthy();
  expect(document.activeElement).toBe(document.body);
  await waitFor(() => expect(screen.queryByText("First")).toBeNull(), { timeout: 3000 });
});

it("opens anew while the last one is still leaving", () => {
  const { rerender } = render(<Page name="First" />);
  rerender(<Page name={null} />);
  rerender(<Page name="Second" />);
  expect(screen.queryByText("First")).toBeNull();
  expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Second");
});
