"use client";

import { useEffect, useState } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { quietAction } from "./journal/bits";

const notice = "space-y-2 rounded-[18px] border-2 border-(--show-accent-text) p-4 font-semibold";

interface DriftLine {
  amount?: unknown;
}

/**
 * SCRUM-1146: the amounts keep the currency they were entered in.
 *
 * INVARIANT: the currency recorded for the entered amounts is exactly the currency the user saw beside them. Both come from one
 * function, displayedJournalCurrency(resolution) (manualJournalCurrency.ts): the label, the totals and this hook read nothing
 * else. It is null when the form shows no currency (a mix, an unsupported currency, an unknown organization currency).
 *
 * The displayed currency is recorded the moment amounts exist and it is not null, and forgotten when every amount is
 * cleared. Any later change of the displayed currency, whatever its cause (the user picks a bank or account, an account
 * restriction or the organization currency changed under the open form), would silently re-read the typed text in the new
 * currency's scale: `drifted` is then true and the form must not submit until `confirm` records the new currency or the
 * user clears the amounts. While nothing is displayed Submit is blocked anyway (resolution not ok); a currency that comes
 * back different from the recorded one is a drift, the same one comes back without a notice.
 *
 * CLOSED STATE: amounts can only be edited while the displayed currency equals the recorded one (or none is recorded). While
 * `drifted` (a currency is recorded and the displayed currency is anything else, INCLUDING none: a mix, an unsupported
 * currency) the dialog locks every amount input and the add/remove line buttons; the account and bank pickers stay usable.
 * The ways out are (a) `confirm`, which records the displayed currency (only offered when one is displayed), (b) clearing
 * every amount (the notice's "clear" action), or (c) the displayed currency returning to the recorded one, which is safe
 * because no amount could change in between.
 *
 * Accepted case: amounts typed while NO currency was displayed record the first currency shown afterwards. The user never
 * saw a different currency beside those amounts, and the form shows (and sends) exactly that one. Decision record:
 * docs/adr/2026-12-15-manual-journal-entered-currency.md. React's documented "adjust state while rendering" pattern,
 * guarded so it settles in one extra render.
 */
export function useEnteredCurrency(input: {
  lines: ReadonlyArray<DriftLine | undefined>;
  /** displayedJournalCurrency(resolution): the one currency the form shows beside the amounts, or null. */
  displayed: string | null;
  /** The recorded currency, held by the window: the form goes while its accounts cannot be read, the amounts do not. */
  kept: string | null;
  onKept: (entered: string | null) => void;
}) {
  const { lines, displayed, kept, onKept } = input;
  const [entered, setEntered] = useState(kept);
  useEffect(() => onKept(entered), [entered, onKept]);
  const anyAmountTyped = lines.some((l) => String(l?.amount ?? "").trim() !== "");
  if (!anyAmountTyped && entered !== null) setEntered(null);
  else if (anyAmountTyped && entered === null && displayed !== null) setEntered(displayed);
  const drifted = anyAmountTyped && entered !== null && displayed !== entered;
  return {
    drifted,
    entered,
    forget: () => setEntered(null),
    confirm: () => displayed !== null && setEntered(displayed),
  };
}

export function CurrencyDriftNotice(props: {
  drift: ReturnType<typeof useEnteredCurrency>;
  displayed: string | null;
  onClear: () => void;
  t: (key: string) => string;
}) {
  const { drift, displayed, onClear, t } = props;
  if (!drift.drifted || drift.entered === null) return null;
  if (displayed === null) {
    return (
      <div
        role="alert"
        data-testid="manual-journal-currency-undetermined"
        className={notice}
      >
        <p>{interpolate(t("ManualJournalCurrencyUndetermined"), { currency: drift.entered })}</p>
        <button type="button" data-testid="manual-journal-currency-drift-clear" onClick={onClear} className={quietAction}>
          {t("ManualJournalCurrencyDriftClear")}
        </button>
      </div>
    );
  }
  return (
    <div role="alert" data-testid="manual-journal-currency-drift" className={notice}>
      <p>{interpolate(t("ManualJournalCurrencyDrifted"), { from: drift.entered, to: displayed })}</p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" data-testid="manual-journal-currency-drift-confirm" onClick={drift.confirm} className={outlineButton}>
          {interpolate(t("ManualJournalCurrencyDriftConfirm"), { currency: displayed })}
        </button>
        <button type="button" data-testid="manual-journal-currency-drift-clear" onClick={onClear} className={quietAction}>
          {t("ManualJournalCurrencyDriftClear")}
        </button>
      </div>
    </div>
  );
}