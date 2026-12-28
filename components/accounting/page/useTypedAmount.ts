import { useEffect, useState } from "react";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Said } from "./said";

/** An amount, and the currency that was shown when somebody began to write it: null when none was shown yet. */
export type TypedAmount = Readonly<{ text: string; under?: string | null }>;

/**
 * An amount belongs to the currency it was written under. When the dealership's currency changes after that, the first
 * press sends nothing and says so, and only the next one takes the amount in the new currency. More typing does not
 * count as that check, because the change can come between two keys.
 */
export function useTypedAmount(t: Said["t"], amount: TypedAmount, onAmount: (amount: TypedAmount) => void, shown: string | null) {
  const [change, setChange] = useState<Readonly<{ before: string; now: string }> | null>(null);
  const { text, under } = amount;
  useEffect(() => {
    if (under === null && shown !== null) onAmount({ text, under: shown });
  }, [text, under, shown, onAmount]);
  return {
    write: (next: string) => onAmount(next === "" ? { text: next } : { text: next, under: under ?? shown }),
    /** Whether the amount may be sent in the currency that is shown now. */
    stands(): boolean {
      const moved = under && shown !== null && under !== shown;
      setChange(moved ? { before: under, now: shown } : null);
      if (moved) onAmount({ text, under: shown });
      return !moved;
    },
    changed: change && change.now === shown ?interpolate(t("CashPageCurrencyChanged"), change) : null,
  };
}
