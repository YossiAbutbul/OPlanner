import React, { useEffect, useState } from "react";
import Modal from "./Modal";
import ColorPicker from "./ColorPicker";
import FieldLabel, { fieldProps } from "./FieldLabel";
import { useFieldErrors } from "../hooks/useFieldErrors";
import { courseNameProblem } from "../utility/initializeDatabase";
import "../css/TabSettingsModal.css";

interface Props {
  isOpen: boolean;
  currentName: string;
  /** Effective current color — pass the persisted color or the auto-generated fallback. */
  currentColor: string;
  /** Whether the persisted color is set (controls Clear-button enabled state). */
  hasExplicitColor: boolean;
  taken: string[]; // names of the other courses in the semester
  onClose: () => void;
  onSave: (name: string, color: string | null) => Promise<void> | void;
}

const capitalizeWords = (s: string) =>
  s.replace(/\b\w/g, (c) => c.toUpperCase());

const CourseEditModal: React.FC<Props> = ({
  isOpen,
  currentName,
  currentColor,
  hasExplicitColor,
  taken,
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(currentName);
  const [color, setColor] = useState<string | null>(
    hasExplicitColor ? currentColor : null
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setName(capitalizeWords(currentName));
      setColor(hasExplicitColor ? currentColor : null);
      setBusy(false);
    }
  }, [isOpen, currentName, currentColor, hasExplicitColor]);

  const { errorOf, check } = useFieldErrors(
    { "course-edit-name": courseNameProblem(capitalizeWords(name), taken) },
    isOpen
  );

  const handleSave = async () => {
    if (!check()) return;
    setBusy(true);
    try {
      await onSave(capitalizeWords(name.trim()), color);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const effectiveColor = color || currentColor;

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !busy && onClose()}
      title="Edit course"
      footer={
        <>
          <button
            type="button"
            className="app-modal-btn-cancel"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className="app-modal-btn-primary"
            onClick={handleSave}
            disabled={busy}
          >
            {busy ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <FieldLabel htmlFor="course-edit-name" error={errorOf("course-edit-name")}>Name</FieldLabel>
      <input
        {...fieldProps("course-edit-name", errorOf("course-edit-name"))}
        type="text"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") handleSave();
        }}
        autoFocus
        disabled={busy}
      />

      <label style={{ marginTop: "0.85rem" }}>Color</label>
      <ColorPicker
        value={effectiveColor || null}
        onChange={setColor}
        disabled={busy}
      />
    </Modal>
  );
};

export default CourseEditModal;
