"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { mainButton, outlineButton, pageColours } from "@/components/page-kit/styles";
import { useReturnFocus } from "@/components/page-kit/useReturnFocus";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/**
 * The page's dialog: a question, what it is about, its fields and one main button.
 *
 * A form taller than the window scrolls the whole cover, as Radix documents for long
 * dialogs, so no part of the dialog has a scroller of its own. It opens outside
 * <PageFrame>, so it carries the page's colours itself.
 */
export function WorkDialog({ title, about, note, children, ok, onSubmit, onClose, returnTo, onOpenFocus, over = false }: Readonly<{
  title: string;
  /** The task it is about. */
  about?: ReactNode;
  note?: ReactNode;
  children?: ReactNode;
  /** The main button. Without it the dialog only shows something. */
  ok?: string;
  /** Returns whether it was saved; the dialog closes only then. */
  onSubmit?: () => Promise<boolean>;
  onClose: () => void;
  /** Where the keyboard goes when closing takes what opened the dialog off the page. */
  returnTo?: RefObject<HTMLElement | null>;
  /** Where the keyboard starts, for a dialog that does not start at its first control. */
  onOpenFocus?: (event: Event) => void;
  /** What it is about is gone. It closes then, after an answer it still waits for. */
  over?: boolean;
}>) {
  const { t, isRtl } = useLanguage();
  const [saving, setSaving] = useState(false);
  // `saving` reaches a second press only once the page is drawn again; this reaches it at once.
  const busy = useRef(false);
  const [refused, setRefused] = useState(0);
  const content = useRef<HTMLDivElement>(null);
  const returnFocus = useReturnFocus(returnTo);
  const described = Boolean(about || note);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!onSubmit || busy.current) return;
    busy.current = true;
    setSaving(true);
    const saved = await onSubmit().finally(() => {
      busy.current = false;
      setSaving(false);
    });
    if (saved) onClose();
    else setRefused((count) => count + 1);
  }
  // The keyboard goes to the first field that needs an answer, once its message is there.
  useEffect(() => {
    if (refused) content.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [refused]);
  useEffect(() => {
    if (over && !saving) onClose();
  }, [over, saving, onClose]);

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/60 p-3 sm:p-6">
          <DialogPrimitive.Content
            ref={content}
            dir={isRtl ? "rtl" : "ltr"}
            {...(described ? {} : { "aria-describedby": undefined })}
            {...returnFocus}
            onOpenAutoFocus={(event) => {
              returnFocus.onOpenAutoFocus();
              onOpenFocus?.(event);
            }}
            className={cn(
              pageColours,
              "relative w-full max-w-xl rounded-[18px] bg-(--show-page) p-5 text-base font-medium leading-[1.6] [overflow-wrap:anywhere] sm:rounded-[22px] sm:p-7",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <DialogPrimitive.Title className="pt-1.5 text-balance text-[1.375rem] font-extrabold leading-[1.35] sm:text-2xl">
                {title}
              </DialogPrimitive.Title>
              <DialogPrimitive.Close
                disabled={saving}
                aria-label={t("WorkClose")}
                className="-me-2 -mt-1 grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
              >
                <X aria-hidden className="size-5" />
              </DialogPrimitive.Close>
            </div>
            {described && (
              <DialogPrimitive.Description asChild>
                <div>
                  {about && <div className="mt-3 rounded-[14px] bg-(--show-panel) px-4 py-3">{about}</div>}
                  {note && <p className="mt-3 text-muted-foreground">{note}</p>}
                </div>
              </DialogPrimitive.Description>
            )}
            {onSubmit ? (
              <form noValidate onSubmit={submit}>
                <fieldset disabled={saving} className="mt-4 grid gap-4 sm:grid-cols-2">
                  {children}
                </fieldset>
                <div className="mt-6 flex flex-wrap gap-2.5">
                  <button
                    type="submit"
                    disabled={saving}
                    // The second half of a double click would answer a step that has only just come into view.
                    onClick={(event) => event.detail > 1 && event.preventDefault()}
                    className={cn(mainButton, "disabled:opacity-70 max-sm:flex-1")}
                  >
                    {saving ? t("WorkSaving") : ok}
                  </button>
                  <button type="button" disabled={saving} onClick={onClose} className={outlineButton}>
                    {t("WorkBack")}
                  </button>
                </div>
              </form>
            ) : (
              <div className="mt-4">{children}</div>
            )}
          </DialogPrimitive.Content>
        </DialogPrimitive.Overlay>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
