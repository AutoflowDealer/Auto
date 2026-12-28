import type { ComponentProps, ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { pageColours } from "@/components/page-kit/styles";
import { useReturnFocus } from "@/components/page-kit/useReturnFocus";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/**
 * The window of a supplier form that keeps its own buttons and its own rules for closing.
 * It looks like <WorkDialog>; one taller than the screen scrolls the whole cover, never a part of itself.
 */
export function SupplierDialogFrame({ title, note, busy, onClose, children, ...content }: Readonly<{
  title: string;
  note?: string;
  busy: boolean;
  /** Asked to close. The form may still hold on to it, to ask about what was typed. */
  onClose: () => void;
  children: ReactNode;
}> & Pick<ComponentProps<typeof DialogPrimitive.Content>, "role" | "onClickCapture" | "onCloseAutoFocus">) {
  const { t, isRtl } = useLanguage();
  // `content` comes after it: a form that knows its own button gives the keyboard back itself.
  const returnFocus = useReturnFocus();
  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-3 sm:p-6">
          <DialogPrimitive.Content
            dir={isRtl ? "rtl" : "ltr"}
            {...(note ? {} : { "aria-describedby": undefined })}
            {...returnFocus}
            {...content}
            className={cn(
              pageColours,
              "relative w-full max-w-xl space-y-5 rounded-[18px] bg-(--show-page) p-5 text-base font-medium leading-[1.6] [overflow-wrap:anywhere] sm:rounded-[22px] sm:p-7",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <DialogPrimitive.Title className="pt-1.5 text-balance text-[1.375rem] font-extrabold leading-[1.35] sm:text-2xl">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                disabled={busy}
                aria-label={t("WorkClose")}
                className="-me-2 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
              >
                <X aria-hidden className="size-5" />
              </DialogPrimitive.Close>
            </div>
            {note && <DialogPrimitive.Description className="text-muted-foreground">{note}</DialogPrimitive.Description>}
            {children}
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
