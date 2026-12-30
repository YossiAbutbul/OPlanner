import React, { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Modal from "./Modal";
import DeleteModal from "./DeleteModal";
import NotesEditor, { type MentionLink } from "./NotesEditor";

const COLORS = [
  "#7c4dff", "#5e35b1", "#3949ab", "#1e88e5", "#42a5f5", "#039be5",
  "#00acc1", "#26a69a", "#43a047", "#66bb6a", "#9ccc65", "#c0ca33",
  "#ffb300", "#fb8c00", "#f4511e", "#ef5350", "#e53935", "#d81b60",
  "#ec407a", "#ab47bc", "#8d6e63", "#78909c", "#546e7a", "#37474f",
];

const SLIDE = 28;

// The one frame every "add or edit something" dialog uses (tasks, Schedule
// blocks), so they read and behave the same: "New X" / "Edit X" in the
// title, and the same footer in the same order. Delete only exists while
// editing, always sits first on the footer's leading edge, and always asks
// before it deletes. The caller's fields go in the main column; color and
// notes are the same for everything, so they live here, in the side column.
// Expanding the notes turns the dialog to a notes page and back.
interface Props {
  isOpen: boolean;
  onClose: () => void;
  // What's being edited, for the title and the delete question: "task".
  noun: string;
  isEdit: boolean;
  // Name of the item, for "Delete “…”?".
  itemName?: string;
  // False only when there's nothing to save to. A field that's wrong doesn't
  // disable Save: pressing it says which one, and why.
  canSave?: boolean;
  saving?: boolean;
  onSave: () => void;
  // Omit to hide Delete. Resolves once it's deleted; the dialog then closes.
  onDelete?: () => void | Promise<void>;
  // A line above the fields saying something to know first, like the item
  // being from another semester.
  note?: string | null;
  color: string;
  onColorChange: (color: string) => void;
  notes: string;
  onNotesChange: (html: string) => void;
  // Course links the notes offer through "@".
  noteLinks?: MentionLink[];
  children: React.ReactNode;
}

const EditorModal: React.FC<Props> = ({
  isOpen,
  onClose,
  noun,
  isEdit,
  itemName,
  canSave = true,
  saving = false,
  onSave,
  onDelete,
  note,
  color,
  onColorChange,
  notes,
  onNotesChange,
  noteLinks,
  children,
}) => {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const reduceMotion = useReducedMotion();
  const slide = reduceMotion ? 0 : SLIDE;
  const transition = { duration: reduceMotion ? 0.12 : 0.26, ease: [0.22, 1, 0.36, 1] as const };

  // On a phone the form can be longer than the dialog. The notes page takes what
  // shows of it, so the dialog keeps its height as the two trade places.
  const pagesRef = useRef<HTMLDivElement>(null);
  const openNotes = () => {
    const pages = pagesRef.current;
    const dialog = pages?.closest(".app-modal");
    if (pages && dialog) {
      const hidden = dialog.scrollHeight - dialog.clientHeight;
      // An open keyboard squeezes the dialog, so that isn't its height.
      if ("keyboard" in document.documentElement.dataset) pages.style.removeProperty("--notes-height");
      else pages.style.setProperty("--notes-height", `${pages.offsetHeight - hidden}px`);
    }
    setNotesOpen(true);
  };
  const back = () => setNotesOpen(false);
  // Stable: Modal re-runs its focus handling whenever onClose changes.
  const close = useCallback(() => {
    setNotesOpen(false);
    onClose();
  }, [onClose]);

  // Coming back lands on the button that opened the notes.
  const sideRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  useEffect(() => {
    if (wasOpen.current && !notesOpen) sideRef.current?.querySelector<HTMLElement>(".ne-expand-btn")?.focus();
    wasOpen.current = notesOpen;
  }, [notesOpen]);

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={close}
        onBack={notesOpen ? back : undefined}
        title={notesOpen ? "Notes" : `${isEdit ? "Edit" : "New"} ${noun}`}
        footer={
          notesOpen ? (
            <button type="button" className="app-modal-btn-primary" onClick={back}>
              Done
            </button>
          ) : (
            <>
              {isEdit && onDelete && (
                <button
                  type="button"
                  className="app-modal-btn-danger-text"
                  onClick={() => setConfirmDelete(true)}
                  disabled={saving}
                >
                  Delete
                </button>
              )}
              <button type="button" className="app-modal-btn-cancel" onClick={onClose} disabled={saving}>
                Cancel
              </button>
              <button type="button" className="app-modal-btn-primary" onClick={onSave} disabled={!canSave || saving}>
                {saving ? "Saving…" : "Save"}
              </button>
            </>
          )
        }
      >
        <div ref={pagesRef} className={`modal-pages${notesOpen ? " is-notes" : ""}`}>
          <motion.div
            className="modal-main-page"
            inert={notesOpen}
            initial={false}
            animate={{ x: notesOpen ? -slide : 0, opacity: notesOpen ? 0 : 1 }}
            transition={transition}
          >
            {note && (
              <p className="app-modal-note" role="note">
                <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 11v5M12 8h.01" />
                </svg>
                <span>{note}</span>
              </p>
            )}
            <div className="modal-cols">
              <div>{children}</div>
              <div className="modal-side" ref={sideRef}>
                <label>Color</label>
                <div className="tb-color-row">
                  {COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`tb-color-swatch ${c === color ? "tb-color-swatch-active" : ""}`}
                      style={{ background: c }}
                      aria-label={`Color ${c}`}
                      onClick={() => onColorChange(c)}
                    />
                  ))}
                </div>
                <label>Notes</label>
                <NotesEditor
                  value={notes}
                  onChange={onNotesChange}
                  links={noteLinks}
                  onSave={onSave}
                  onExpand={() => openNotes()}
                />
              </div>
            </div>
          </motion.div>
          <div className="modal-notes-frame">
            <AnimatePresence initial={false}>
              {notesOpen && (
                <motion.div
                  key="notes"
                  className="modal-notes-page"
                  initial={{ x: slide, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  exit={{ x: slide, opacity: 0 }}
                  transition={transition}
                >
                  <NotesEditor page placeholder="Write anything" value={notes} onChange={onNotesChange} links={noteLinks} onSave={back} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </Modal>
      {isEdit && onDelete && (
        <DeleteModal
          isOpen={confirmDelete}
          onClose={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await onDelete();
            setConfirmDelete(false);
            onClose();
          }}
          title={`Delete ${noun}`}
          message={`Delete “${itemName?.trim() || `this ${noun}`}”? This can't be undone.`}
        />
      )}
    </>
  );
};

export default EditorModal;
