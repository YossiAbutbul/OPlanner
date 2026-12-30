import { useCallback, useMemo, useState, type ReactNode } from "react";
import { LingerContext } from "../hooks/useLinger";

/** Goes around `{open && <SomeDialog />}`: keeps the dialog there until it has
 *  left the screen, instead of it vanishing the moment `open` turns false. */
const Linger = ({ children }: { children: ReactNode }) => {
  const open = !!children;
  const [kept, setKept] = useState<ReactNode>(null);
  const [wasOpen, setWasOpen] = useState(false);
  // Opened again while the last one leaves: a new dialog, not the old one's state.
  const [round, setRound] = useState(0);
  if (open && children !== kept) setKept(children);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setRound(round + 1);
  }

  const gone = useCallback(() => setKept(null), []);
  const value = useMemo(() => ({ open, gone }), [open, gone]);
  const shown = open ? children : kept;
  return shown ? (
    <LingerContext.Provider key={round} value={value}>
      {shown}
    </LingerContext.Provider>
  ) : null;
};

export default Linger;
