import React, { useState } from "react";
import Modal from "../Modal";
import FieldLabel, { fieldProps } from "../FieldLabel";
import { useFieldErrors } from "../../hooks/useFieldErrors";
import { capitalizeWords } from "../../utility/dayCalendar";
import { addCourse, courseNameProblem } from "../../utility/initializeDatabase";

interface Props {
  isOpen: boolean;
  year: number;
  semesterKey: string;
  taken: string[]; // course names already in the semester
  onClose: () => void;
  onAdded: (courseName: string) => void;
  onError: (msg: string) => void;
}

const AddCourseModal: React.FC<Props> = ({
  isOpen,
  year,
  semesterKey,
  taken,
  onClose,
  onAdded,
  onError,
}) => {
  const [name, setName] = useState("");
  const [adding, setAdding] = useState(false);

  const { errorOf, check } = useFieldErrors(
    { "new-course-name": courseNameProblem(capitalizeWords(name), taken) },
    isOpen
  );

  const close = () => {
    if (adding) return;
    setName("");
    onClose();
  };

  const submit = async () => {
    if (adding || !check()) return;
    setAdding(true);
    try {
      const finalName = capitalizeWords(name.trim());
      if (!(await addCourse(year, semesterKey, finalName))) {
        throw new Error("The course wasn't added. Check your connection and try again.");
      }
      setName("");
      onAdded(finalName);
    } catch (e) {
      onError(e instanceof Error ? e.message : "Failed to add course.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Add course"
      footer={
        <>
          <button className="app-modal-btn-cancel" onClick={close} disabled={adding}>
            Cancel
          </button>
          <button
            className="app-modal-btn-primary"
            onClick={submit}
            disabled={adding}
          >
            {adding ? "Adding…" : "Add"}
          </button>
        </>
      }
    >
      <FieldLabel htmlFor="new-course-name" error={errorOf("new-course-name")}>Name</FieldLabel>
      <input
        {...fieldProps("new-course-name", errorOf("new-course-name"))}
        autoFocus
        type="text"
        value={name}
        placeholder="e.g. Algorithms"
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
        }}
        disabled={adding}
      />
    </Modal>
  );
};

export default AddCourseModal;
