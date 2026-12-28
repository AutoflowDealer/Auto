"use client";
import { useRef, useState, type ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { pageColours } from "@/components/page-kit/styles";
import { useReturnFocus } from "@/components/page-kit/useReturnFocus";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

/**
 * A window over a page of the books. Render it only while it is open: what is typed in it lives and ends with it.
 * It stays open while something is being sent.
 */
export function BooksWindow({ title, note, wide, busy, onClose, children }: Readonly<{
  title: ReactNode;
  note: ReactNode;
  wide?: boolean;
  busy: boolean;
  onClose: () => void;
  children: ReactNode;
}>) {
  const { t } = useLanguage();
  const focus = useReturnFocus();
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent
        tall
        closeLabel={t("Close")}
        className={cn(
          pageColours,
          "@container grid-cols-1 gap-5 rounded-[22px] bg-(--show-page) p-5 text-base font-medium leading-[1.6] tabular-nums [overflow-wrap:anywhere] sm:rounded-[22px] sm:p-7",
          wide ? "max-w-4xl" : "max-w-lg",
        )}
        onCloseAutoFocus={focus.onCloseAutoFocus}
        onOpenAutoFocus={(event) => {
          focus.onOpenAutoFocus();
          // A held Enter must not press a button nobody has read yet, so the reader starts at the title.
          event.preventDefault();
          heading.current?.focus();
        }}
      >
        <div className="pe-9">
          <DialogTitle
            ref={heading}
            tabIndex={-1}
            className="text-balance text-[1.375rem] font-extrabold leading-snug tracking-normal outline-none"
          >
            {title}
          </DialogTitle>
          <DialogDescription className="mt-1.5 text-base">{note}</DialogDescription>
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Sends once at a time, and keeps in words why it was not sent or what the server refused. */
export function useSend() {
  const { t } = useLanguage();
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  async function send(action: () => Promise<unknown>, sent: () => void) {
    // The button turns off one render later than a quick second press.
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setRefusal(null);
    try {
      await action();
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return;
    } finally {
      sending.current = false;
      setBusy(false);
    }
    sent();
  }
  return { busy, refusal, setRefusal, send };
}

/**
 * A key that stays the same while the same thing is sent again, so that a try which reached the server and lost its
 * answer is not recorded a second time. Changed content is a new thing, and changed back it is the first one again.
 */
export function useSameKey() {
  const keys = useRef(new Map<string, string>());
  return (content: string) => {
    const key = keys.current.get(content) ?? crypto.randomUUID();
    keys.current.set(content, key);
    return key;
  };
}
