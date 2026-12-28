"use client";

import type { ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
import { Root as Dialog, Portal, Content, Close } from "@radix-ui/react-dialog";
import { X } from "lucide-react";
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
      modal={false}
      onOpenChange={(open) => {
        if (!open) closeExpenseAssistant();
      }}
    >
      <Portal>
        <Content
          aria-modal="false"
          onInteractOutside={(event) => event.preventDefault()}
          data-autoflow-chat=""
          dir={ar ? "rtl" : "ltr"}
          className={cn(
            pageColours,
            "fixed bottom-[max(0.5rem,env(safe-area-inset-bottom))] end-2 z-40 flex h-[min(40rem,calc(100dvh-1rem))] w-[min(25rem,calc(100vw-1rem))] min-w-0 flex-col overflow-y-auto overscroll-contain rounded-[20px] border bg-(--show-page) text-base font-medium leading-normal shadow-2xl [overflow-wrap:anywhere] md:bottom-22 md:end-5 md:h-[min(40rem,calc(100dvh-6.5rem))] print:hidden",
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
          <Close aria-label={closeLabel} className="absolute end-2 top-3 grid size-11 place-items-center rounded-full text-white hover:bg-white/15 focus-visible:outline-2">
            <X aria-hidden className="size-5" />
          </Close>
        </Content>
      </Portal>
    </Dialog>
  );
}
