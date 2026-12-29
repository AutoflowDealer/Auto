/** The banks' first balances: one that is still not in the books, and the comparison with what was written. */
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { BankOpeningReconciliationPanel } from "../bankAccounts/BankOpeningReconciliationPanel";
import { minorMoney } from "../page/minorMoney";
import { dayText, type Said } from "../page/said";
import type { CashReads, Offer } from "./useCashReads";

export const offerMoney = (said: Said, { amountMinor, currency }: Offer) => minorMoney(said, { minor: amountMinor, currency });

/** The server's own reason in the reader's language, or the general one when it names none that has words. */
function whyNot({ t }: Said, { blockedReason }: Offer): string {
  const key = `ServerError_${blockedReason}`;
  const words = blockedReason ? t(key) : key;
  return words === key ? t("BankLateOpeningCannotNow") : words;
}

/** The server offers these to the owner alone. */
export function LateOpenings({ offers, said, onRecord, onRetry }: Readonly<{
  offers: CashReads["offers"];
  said: Said;
  onRecord: (offer: Offer) => void;
  onRetry: () => void;
}>) {
  const { t } = said;
  if (offers.state === "failed")
    return (
      <div role="alert" className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
        <p className="font-bold text-(--show-amber-text)">{t("CashPageLateUnread")}</p>
        <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>
      </div>
    );
  if (offers.state !== "ready" || offers.data.length === 0) return null;
  const first = offers.data.find(({ canPostLateOpening }) => canPostLateOpening);
  return (
    <div data-testid="bank-late-opening-panel" className="space-y-4">
      {offers.data.map((offer) => (
        <StatusPanel
          key={offer.bankAccountId}
          id={`late-${offer.bankAccountId}`}
          turn={t("CashPageLateTurn")}
          sentence={t("CashPageLate")}
          values={{ bank: offer.name }}
        >
          <p className="text-muted-foreground">
            {interpolate(t("CashPageLateNote"), { amount: offerMoney(said, offer), day: dayText(said, offer.openingBalanceDate) })}
          </p>
          {offer.canPostLateOpening ? (
            <button
              type="button"
              aria-haspopup="dialog"
              aria-describedby={`late-${offer.bankAccountId}`}
              onClick={() => onRecord(offer)}
              className={cn(offer === first ? mainButton : outlineButton, "mt-5 max-sm:w-full")}
            >
              {interpolate(t("CashPageLateDo"), { amount: offerMoney(said, offer) })}
            </button>
          ) : (
            <p className="mt-3 font-bold text-(--show-amber-text)">{whyNot(said, offer)}</p>
          )}
        </StatusPanel>
      ))}
    </div>
  );
}

export function FirstDay({ opening, said, onRetry }: Readonly<{ opening: CashReads["opening"]; said: Said; onRetry: () => void }>) {
  const { t } = said;
  const data = opening.state === "ready" ? opening.data : null;
  if (data?.status === "NO_OPENING") return null;
  const differs = data?.status === "OK" && (Boolean(data.unexplainedOpeningDifference) || Boolean(data.unattributedOpeningMinor));
  const summary = opening.state === "failed" ? t("CashPageFirstUnread")
    : data?.status === "OPENING_PROOF_UNAVAILABLE" ? t("CashPageUnsure")
    : differs ? t("CashPageFirstDiffers")
    : t("CashPageFirstHint");
  const waits = opening.state === "failed" || data?.status === "OPENING_PROOF_UNAVAILABLE" || differs;
  return (
    <ClosedRow title={t("CashPageFirst")} summary={waits ? <span className="font-bold text-(--show-amber-text)">{summary}</span> : summary}>
      {opening.state === "failed" ? (
        <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>
      ) : data ? (
        <BankOpeningReconciliationPanel reconciliation={data} formatMinor={(minor, currency) => minorMoney(said, { minor, currency })} />
      ) : (
        <p role="status" className="text-muted-foreground">{t("CashPageFirstReading")}</p>
      )}
    </ClosedRow>
  );
}
