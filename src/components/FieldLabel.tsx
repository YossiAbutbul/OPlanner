import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CircleAlert } from "lucide-react";
import { SPRING_SNAPPY } from "../utility/motion";
import "../css/FieldLabel.css";

// Says what's wrong with a field. It appears in space the form already has,
// so nothing around it moves.
export const FieldError: React.FC<{ id: string; error?: string }> = ({ id, error }) => {
  const reduceMotion = useReducedMotion();
  const away = reduceMotion ? { opacity: 0 } : { opacity: 0, y: 5 };
  return (
    <AnimatePresence>
      {error && (
        <motion.span
          id={`${id}-error`}
          className="field-error"
          role="alert"
          initial={away}
          animate={{ opacity: 1, y: 0 }}
          exit={away}
          transition={SPRING_SNAPPY}
        >
          <CircleAlert size={13} strokeWidth={2.4} aria-hidden />
          {error}
        </motion.span>
      )}
    </AnimatePresence>
  );
};

// The field itself: spread onto the input the label belongs to.
// eslint-disable-next-line react-refresh/only-export-components
export const fieldProps = (id: string, error?: string) => ({
  id,
  "aria-invalid": error ? true : undefined,
  "aria-describedby": error ? `${id}-error` : undefined,
});

// A form's own error (offline, too many attempts) takes the place of the note
// it stands on, so it needs no room of its own either.
export const NoteOrError: React.FC<{ error?: string | null; children: React.ReactNode }> = ({ error, children }) => {
  const reduceMotion = useReducedMotion();
  const away = reduceMotion ? { opacity: 0 } : { opacity: 0, y: 5 };
  return (
    <div className={`note-or-error${error ? " has-error" : ""}`}>
      <div className="note-under">{children}</div>
      <AnimatePresence>
        {error && (
          <motion.p
            className="note-error"
            role="alert"
            initial={away}
            animate={{ opacity: 1, y: 0 }}
            exit={away}
            transition={SPRING_SNAPPY}
          >
            {error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
};

interface Props {
  htmlFor: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}

// A field's label, with its error on the other end of the same line.
const FieldLabel: React.FC<Props> = ({ htmlFor, error, className, children }) => (
  <div className="field-label">
    <label htmlFor={htmlFor} className={className}>
      {children}
    </label>
    <FieldError id={htmlFor} error={error} />
  </div>
);

export default FieldLabel;
