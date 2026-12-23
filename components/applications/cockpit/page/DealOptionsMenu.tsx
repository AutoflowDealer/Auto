import { useState } from "react";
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
  const copyNumber = async (number: string) => {
    try {
      await navigator.clipboard.writeText(number);
      setSaid(t("DealPageNumberCopied"));
    } catch (error) {
      console.error(error);
      setSaid(fill(t, "DealPageNumberNotCopied", { number }));
    }
    window.setTimeout(() => setSaid(""), 4000);
  };
  const unwindHint =
    unwind && !unwind.offered && unwind.hint
      ? (known(t, `ServerError_${unwind.hint.code}`) ?? unwind.hint.message)
      : undefined;

  const hasItems =
    number !== null || corrections.length > 0 || forwardCorrection || chequeReturn || cancel || cashCancel ||
    unwind?.offered || cancelHint || unwindHint;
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
        <DropdownMenuContent
          align="end"
          sideOffset={8}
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
          {/* A set-off moved no cash, so it is never "returned" (SCRUM-1068 D1). */}
          {forwardCorrection && !forwardCorrection.setOff && (
            <DropdownMenuItem
              className={item}
              data-testid="deal-forward-returned"
              onSelect={() => forwardCorrection.onOpen("RETURNED")}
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
          {!cancel && cancelHint && (
            <p className={note} data-testid="deal-cancel-manager-hint">
              {t(cancelHint === "FORWARD" ? "CancelWaitsForForward" : "ManagerCancelsFinalizedDeal")}
            </p>
          )}
          {unwindHint && (
            <p className={note} data-testid="deal-unwind-hint">
              {unwindHint}
            </p>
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
