import { useRef, type RefObject } from "react";
import { PAGE_TITLE_ID } from "./PageFrame";

/**
 * For the content of a Radix dialog that has no trigger of its own: closing it gives the
 * keyboard back to what opened it, or, when that has left the page, to `instead` or the page's title.
 */
export function useReturnFocus(instead?: RefObject<HTMLElement | null>) {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement as HTMLElement;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      // Safari does not focus a button that is pressed: the body is then what had the keyboard.
      const from = opener.current?.isConnected && opener.current !== document.body ? opener.current : null;
      (from ?? instead?.current ?? document.getElementById(PAGE_TITLE_ID))?.focus();
    },
  };
}
