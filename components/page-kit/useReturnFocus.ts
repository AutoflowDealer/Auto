import { useRef } from "react";
import { PAGE_TITLE_ID } from "./PageFrame";

/**
 * For the content of a Radix dialog that has no trigger of its own: closing it gives the
 * keyboard back to what opened it, or to the page's title when that has left the page.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);
  return {
    onOpenAutoFocus: () => {
      opener.current = document.activeElement as HTMLElement;
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault();
      const back = opener.current?.isConnected ? opener.current : document.getElementById(PAGE_TITLE_ID);
      back?.focus();
    },
  };
}
