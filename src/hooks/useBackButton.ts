import { useEffect, useRef } from "react";
import { useToast } from "../context/ToastContext";
import { addBackLayer, watchBackButton } from "../utility/backButton";
import { usePwaMobile } from "./usePwaMobile";

// While `open`, Android's back button calls `close` instead of leaving.
export const useBackLayer = (open: boolean, close: () => void) => {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => (open ? addBackLayer(() => latest.current()) : undefined), [open]);
};

// For the whole app. `home` goes to the first screen; false when on it.
export const useBackButton = (home: () => boolean) => {
  const enabled = usePwaMobile() && /Android/i.test(navigator.userAgent);
  const { info, dismiss } = useToast();
  const latest = useRef(home);
  useEffect(() => { latest.current = home; });
  useEffect(() => {
    if (!enabled) return;
    return watchBackButton(
      () => latest.current(),
      () => {
        // Phones only show toasts that stay until dismissed.
        const id = info("Press back again to exit", { sticky: true });
        return () => dismiss(id);
      }
    );
  }, [enabled, info, dismiss]);
};
