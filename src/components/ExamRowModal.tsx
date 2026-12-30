import React, { useEffect, useState } from "react";
import Modal from "./Modal";
import FieldLabel, { fieldProps } from "./FieldLabel";
import { useFieldErrors } from "../hooks/useFieldErrors";
import { isValidLinkUrl, MAX_EXAM_LABEL_LEN } from "../services/courseMeta";
import "../css/ExamsPanel.css";

interface Props {
  isOpen: boolean;
  initialName: string;
  initialUrl: string;
  initialSolutionUrl: string;
  onSave: (name: string, url: string, solutionUrl: string) => void;
  onClose: () => void;
}

// Prepend https:// when the user typed a bare domain, so the link is clickable.
const normalizeUrl = (raw: string): string => {
  const s = raw.trim();
  if (!s) return "";
  return /^https?:\/\//i.test(s) ? s : `https://${s}`;
};

const ExamRowModal: React.FC<Props> = ({
  isOpen,
  initialName,
  initialUrl,
  initialSolutionUrl,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(initialName);
  const [url, setUrl] = useState(initialUrl);
  const [solutionUrl, setSolutionUrl] = useState(initialSolutionUrl);

  // Re-seed the fields each time the modal opens for a (possibly different) row.
  useEffect(() => {
    if (isOpen) {
      setName(initialName);
      setUrl(initialUrl);
      setSolutionUrl(initialSolutionUrl);
    }
  }, [isOpen, initialName, initialUrl, initialSolutionUrl]);

  const badLink = (raw: string) => !!raw.trim() && !isValidLinkUrl(normalizeUrl(raw)) && "That's not a link";
  const { errorOf, show, check } = useFieldErrors(
    { "exam-name": !name.trim() && "Enter a name", "exam-url": badLink(url), "exam-solution": badLink(solutionUrl) },
    isOpen
  );

  const save = () => {
    if (!check()) return;
    onSave(name.trim(), normalizeUrl(url), normalizeUrl(solutionUrl));
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Edit exam"
      footer={
        <>
          <button className="app-modal-btn-cancel" onClick={onClose}>
            Cancel
          </button>
          <button className="app-modal-btn-primary" onClick={save}>
            Save
          </button>
        </>
      }
    >
      <FieldLabel htmlFor="exam-name" error={errorOf("exam-name")}>Exam name</FieldLabel>
      <input
        {...fieldProps("exam-name", errorOf("exam-name"))}
        type="text"
        autoFocus
        maxLength={MAX_EXAM_LABEL_LEN}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") save(); }}
        placeholder="e.g. 2022b Moed A"
      />
      <FieldLabel htmlFor="exam-url" error={errorOf("exam-url")}>Exam link (optional)</FieldLabel>
      <input
        {...fieldProps("exam-url", errorOf("exam-url"))}
        type="text"
        inputMode="url"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        onBlur={() => show("exam-url")}
        onKeyDown={(e) => { if (e.key === "Enter") save(); }}
        placeholder="https://…"
      />
      <FieldLabel htmlFor="exam-solution" error={errorOf("exam-solution")}>Solution link (optional)</FieldLabel>
      <input
        {...fieldProps("exam-solution", errorOf("exam-solution"))}
        type="text"
        inputMode="url"
        value={solutionUrl}
        onChange={(e) => setSolutionUrl(e.target.value)}
        onBlur={() => show("exam-solution")}
        onKeyDown={(e) => { if (e.key === "Enter") save(); }}
        placeholder="https://…"
      />
    </Modal>
  );
};

export default ExamRowModal;
