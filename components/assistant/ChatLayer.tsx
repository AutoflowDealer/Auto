"use client";

import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { pageColours } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { closeExpenseAssistant } from "./expenseAssistantStore";

export function ChatLayer({screen, ar, above, box, layer, surface, returnFocusTo, closePanel, closeLabel, pageLabel, children}: Readonly<{
  screen: boolean; ar: boolean; above: boolean; box: RefObject<HTMLTextAreaElement | null>; layer: RefObject<HTMLDivElement | null>;
  surface: HTMLElement | null; returnFocusTo: HTMLElement | null; closePanel: () => void; closeLabel: string; pageLabel: string; children: ReactNode;
}>) {
  if (screen)
    return createPortal(
      <div
        data-autoflow-chat-layer=""
        popover="manual"
        ref={layer}
        className={cn(
          "pointer-events-none fixed inset-0 z-[110] m-0 grid h-dvh max-h-none w-full max-w-none justify-items-end overflow-y-auto border-0 bg-transparent p-2",
          above ? "items-start" : "items-end",
        )}
      >
        <section
          role="dialog"
          aria-modal="false"
          data-autoflow-chat=""
          dir={ar ? "rtl" : "ltr"}
          aria-label={pageLabel}
          className={cn(
            pageColours,
            "pointer-events-auto flex w-full min-w-0 max-w-sm flex-col gap-1 rounded-[18px] border bg-background p-2.5 shadow-xl [overflow-wrap:anywhere]",
          )}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape" && !e.nativeEvent.isComposing && !e.repeat) {
              e.preventDefault();
              closePanel();
            }
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {children}
        </section>
      </div>,
      surface?.isConnected ? surface : document.body,
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeExpenseAssistant();
      }}
    >
      <DialogContent
        tall
        closeLabel={closeLabel}
        data-autoflow-chat=""
        dir={ar ? "rtl" : "ltr"}
        className={cn(
          pageColours,
          "flex min-w-0 max-w-xl flex-col gap-5 rounded-[18px] border-none bg-(--show-page) p-5 text-base font-medium leading-[1.6] [overflow-wrap:anywhere] sm:rounded-[22px] sm:p-7 [&>button:last-child]:end-3 [&>button:last-child]:top-3",
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (!layer.current?.isConnected) returnFocusTo?.focus();
        }}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          box.current?.focus();
        }}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}
