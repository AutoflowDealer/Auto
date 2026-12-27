import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useReturnFocus } from "@/components/page-kit/useReturnFocus";

/**
 * The page's one open window. It keeps what it was opened with, whatever the lists behind it do since. `close` names the
 * window it is for, so that a save which ends late does not close the one opened after it.
 */
export function useOpenWindow<T extends object>() {
  const [opened, setOpened] = useState<T | null>(null);
  const openNow = useRef<T | null>(null);
  const focus = useReturnFocus();
  return {
    opened,
    open(next: T) {
      focus.onOpenAutoFocus();
      openNow.current = next;
      setOpened(next);
    },
    close(window: T | null) {
      if (window !== openNow.current) return;
      openNow.current = null;
      // The keyboard goes back once the window is gone: until then the window holds it.
      flushSync(() => setOpened(null));
      focus.onCloseAutoFocus(new Event("close"));
    },
  };
}
