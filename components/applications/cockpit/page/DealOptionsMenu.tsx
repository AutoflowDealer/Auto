import { useEffect, useRef, useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { outlineButton, pageColours } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import { fill, known, type T } from "./dealPageText";

const item = "min-h-11 cursor-pointer rounded-[9px] px-3 py-2 text-base font-medium";
const danger = cn(item, "text-destructive focus:text-destructive");
const note = "px-3 pb-2 pt-1 text-sm text-muted-foreground";
const NOTES_ID = "deal-options-notes";

export type Correction = Readonly<{ labelKey: string; onOpen: () => void }>;

/** The one place for what is not the next step: corrections, and calling the deal off. */
export function DealOptionsMenu({
  number,
  corrections,
  forwardCorrection,
  chequeReturn,
  cancel,
  cashCancel,
  cancelHint,
  unwind,
  t,
}: Pick<
  DealCockpitViewProps,
  "forwardCorrection" | "chequeReturn" | "cancel" | "cashCancel" | "cancelHint" | "unwind"
> &
  Readonly<{ number: string | null; corrections: readonly Correction[]; t: T }>) {
  const [said, setSaid] = useState("");
  const messageTimer = useRef<number | undefined>(undefined);
  const onPage = useRef(false);
  useEffect(() => {
    // Set here, not in useRef: StrictMode runs the cleanup once and then this again.
    onPage.current = true;
    return () => {
      onPage.current = false;
      window.clearTimeout(messageTimer.current);
    };
  }, []);
  const copyNumber = async (number: string) => {
    let message: string;
    try {
      await navigator.clipboard.writeText(number);
      message = t("DealPageNumberCopied");
    } catch (error) {
      console.error(error);
      message = fill(t, "DealPageNumberNotCopied", { number });
    }
    // The clipboard may answer after the page is left.
    if (!onPage.current) return;
    setSaid(message);
    window.clearTimeout(messageTimer.current);
    messageTimer.current = window.setTimeout(() => setSaid(""), 4000);
  };
  // A set-off moved no cash, so it is never "returned" (SCRUM-1068 D1).
  const mayReturnForward = forwardCorrection !== undefined && !forwardCorrection.setOff;
  const unwindHint =
    unwind && !unwind.offered && unwind.hint
      ? (known(t, `ServerError_${unwind.hint.code}`) ?? unwind.hint.message)
      : undefined;
  const showCancelHint = !cancel && cancelHint !== undefined;
  // Said before it starts: once it has, the panel says where it is.
  const showPaidNote = unwind !== undefined && unwind.offered && unwind.status.status !== "ACTIVE";
  const hasNotes = showCancelHint || showPaidNote || unwindHint !== undefined;

  const hasItems =
    number !== null || corrections.length > 0 || forwardCorrection?.canVoid || mayReturnForward || chequeReturn ||
    cancel || cashCancel || unwind?.offered || hasNotes;
  if (!hasItems) return null;

  return (
    <div className="relative shrink-0">
      <DropdownMenu>
        <DropdownMenuTrigger
          data-testid="deal-options"
          className={cn(outlineButton, "bg-card px-3.5 font-semibold @min-[640px]:px-5")}
        >
          {t("DealPageOptions")}
        </DropdownMenuTrigger>
        {/* Text between menu items is skipped by a screen reader's menu mode, so the notes describe the menu. */}
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          aria-describedby={hasNotes ? NOTES_ID : undefined}
          className={cn(pageColours, "w-[260px] max-w-[calc(100vw-2rem)] rounded-[14px] p-2")}
        >
          {number !== null && (
            <DropdownMenuItem className={item} onSelect={() => void copyNumber(number)}>
              {t("DealPageCopyNumber")}
            </DropdownMenuItem>
          )}
          {corrections.map((correction) => (
            <DropdownMenuItem key={correction.labelKey} className={item} onSelect={correction.onOpen}>
              {t(correction.labelKey)}
            </DropdownMenuItem>
          ))}
          {forwardCorrection?.canVoid && (
            <DropdownMenuItem
              className={item}
              data-testid="deal-forward-void"
              onSelect={() => forwardCorrection.onOpen("VOID")}
            >
              {t(forwardCorrection.setOff ? "ForwardSetOffVoidAction" : "ForwardVoidAction")}
            </DropdownMenuItem>
          )}
          {mayReturnForward && (
            <DropdownMenuItem
              className={item}
              data-testid="deal-forward-returned"
              onSelect={() => forwardCorrection?.onOpen("RETURNED")}
            >
              {t("ForwardReturnedAction")}
            </DropdownMenuItem>
          )}
          {chequeReturn && (
            <DropdownMenuItem className={item} data-testid="deal-cheque-returned-by-bank" onSelect={chequeReturn.onOpen}>
              {t("ChequeReturnedByBankAction")}
            </DropdownMenuItem>
          )}
          {cancel && (
            <DropdownMenuItem
              className={danger}
              data-testid="deal-cancel-application"
              onSelect={() => cancel.onOpenChange(true)}
            >
              {t("DealPageCancel")}
            </DropdownMenuItem>
          )}
          {!cancel && cashCancel && (
            <DropdownMenuItem
              className={danger}
              data-testid="deal-cancel-deal"
              onSelect={() => cashCancel.onOpenChange(true)}
            >
              {t("DealPageCancel")}
            </DropdownMenuItem>
          )}
          {unwind?.offered && (
            <DropdownMenuItem
              className={danger}
              data-testid="deal-unwind-deal"
              onSelect={() => unwind.onOpenChange(true)}
            >
              {t(unwind.status.status === "ACTIVE" ? "DealPageUnwindResume" : "DealPageUnwind")}
            </DropdownMenuItem>
          )}
          {hasNotes && (
            <div id={NOTES_ID}>
              {showCancelHint && (
                <p className={note} data-testid="deal-cancel-manager-hint">
                  {t(cancelHint === "FORWARD" ? "CancelWaitsForForward" : "ManagerCancelsFinalizedDeal")}
                </p>
              )}
              {showPaidNote && (
                <p className={note} data-testid="deal-unwind-paid-note">
                  {t("DealPageUnwindPaidNote")}
                </p>
              )}
              {unwindHint && (
                <p className={note} data-testid="deal-unwind-hint">
                  {unwindHint}
                </p>
              )}
            </div>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <p
        role="status"
        className={
          said
            ? "absolute end-0 top-full z-10 mt-2 w-max max-w-[260px] rounded-[14px] bg-[#eaf3ee] px-4 py-2 text-sm font-bold text-[#2c664c] dark:bg-[#1a2b22] dark:text-[#93d3b2]"
            : "sr-only"
        }
      >
        {said}
      </p>
    </div>
  );
}
