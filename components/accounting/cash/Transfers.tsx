/** What was moved between the box and the banks, newest first, and undoing one of them. */
import { useEffect, useRef } from "react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Fact, facts, MinorAmount, MoneyLine } from "../page/MoneyLine";
import { quietAction } from "../page/parts";
import { dayText, type Said } from "../page/said";
import type { CashReads, Transfer } from "./useCashReads";

/** The dashboard links to it. */
const SECTION_ID = "bank-transfers";

/** Where it came from and where it went. The server names no bank for the cash box. */
export const transferPlaces = ({ t }: Said, { fromBankName, toBankName }: Transfer) => ({
  from: `\u2068${fromBankName ?? t("CashPageBox")}\u2069`,
  to: `\u2068${toBankName ?? t("CashPageBox")}\u2069`,
});

export function Transfers({ transfers, said, pages, onPages, onUndo, onRetry }: Readonly<{
  transfers: CashReads["transfers"];
  said: Said;
  /** The pages opened so far, after the newest. */
  pages: readonly string[];
  onPages: (pages: readonly string[]) => void;
  /** Missing for someone who may not undo one. */
  onUndo?: (transfer: Transfer) => void;
  onRetry: () => void;
}>) {
  const { t } = said;
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The button that was pressed may not be on the next page, so the keyboard goes to the start of the list. */
  function turnTo(next: readonly string[]) {
    onPages(next);
    heading.current?.focus();
  }
  // A link to #bank-transfers arrives before this section exists, so the browser finds nothing to scroll to.
  useEffect(() => {
    if (window.location.hash === `#${SECTION_ID}`) section.current?.scrollIntoView?.({ block: "start" });
  }, []);
  const data = transfers.state === "ready" ? transfers.data : null;
  const older = data?.nextCursor;
  return (
    <section ref={section} id={SECTION_ID} aria-labelledby={`${SECTION_ID}-title`} className="scroll-mt-4 space-y-3">
      <h2 ref={heading} id={`${SECTION_ID}-title`} tabIndex={-1} className="text-xl font-extrabold">{t("CashPageTransfers")}</h2>
      {transfers.state === "loading" ? (
        <p role="status" className="text-muted-foreground">{t("CashPageTransfersReading")}</p>
      ) : !data ? (
        <div role="alert" className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
          <p className="font-bold text-(--show-amber-text)">{t("CashPageTransfersUnread")}</p>
          <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>
        </div>
      ) : data.transfers.length === 0 ? (
        <p className="text-muted-foreground">{t(pages.length > 0 ? "CashPageTransfersNoMore" : "CashPageTransfersNone")}</p>
      ) : (
        <ClosedRows>
          {data.transfers.map((transfer) => {
            const name = interpolate(t("CashPageFromTo"), transferPlaces(said, transfer));
            return (
              <ClosedRow
                key={transfer.eventId}
                line={
                  <MoneyLine
                    name={name}
                    small={dayText(said, transfer.accountingDate)}
                    state={transfer.reversed ? { tone: "quiet", words: t("CashPageUndone") } : null}
                  >
                    <MinorAmount amount={{ minor: transfer.amountMinor, currency: transfer.currency }} said={said} />
                  </MoneyLine>
                }
              >
                <dl className={facts}>
                  <Fact name={t("CashPageReference")}><bdi>{transfer.reference || "—"}</bdi></Fact>
                </dl>
                {onUndo && !transfer.reversed && (
                  <button type="button" aria-haspopup="dialog" aria-label={`${t("CashPageUndo")}: ${name}`} onClick={() => onUndo(transfer)} className={quietAction}>
                    {t("CashPageUndo")}
                  </button>
                )}
              </ClosedRow>
            );
          })}
        </ClosedRows>
      )}
      <div className="flex flex-wrap gap-2.5 empty:hidden">
        {pages.length > 0 && (
          <button type="button" onClick={() => turnTo(pages.slice(0, -1))} className={cn(outlineButton, "px-4")}>{t("BankTransferNewer")}</button>
        )}
        {older && (
          <button type="button" onClick={() => turnTo([...pages, older])} className={cn(outlineButton, "px-4")}>{t("BankTransferOlder")}</button>
        )}
      </div>
    </section>
  );
}
