import { formatMinorAsMajor } from "@/lib/financeFeeTemplateForm";
import {
  moneyDisplayScale,
  parseTypedAmount,
  parseTypedMajorAmount,
} from "@/lib/moneyDisplay";
import type { Advance, Payroll, Run } from "./usePayroll";

// The API accepts a major-unit Number. Refuse to open a confirmation if its
// decimal display or conversion back to minor units would change the entry.
// The server independently validates amounts and authorizes every payment.
export function exactAmount(text: string, currency: string) {
  if (parseTypedMajorAmount(text, currency) === null) return false;
  const scale = moneyDisplayScale(currency);
  const { minor } = parseTypedAmount(text, scale);
  if (minor === null || minor <= 0) return false;
  const major = Number(text);
  return (
    parseTypedAmount(String(major), scale).minor === minor &&
    Math.round(major * 10 ** scale) === minor
  );
}

export function balanceMinor(advance: Advance) {
  return advance.amountMinor - advance.recoveredMinor;
}

export function balanceEntry(advance: Advance) {
  return formatMinorAsMajor(
    balanceMinor(advance),
    moneyDisplayScale(advance.currency),
  );
}

export function scheduledEntries(advance: Advance) {
  const scale = moneyDisplayScale(advance.currency);
  return (advance.repaymentPlan ?? []).map(({ date, amountMinor }) => ({
    date,
    amountMinor,
    text: formatMinorAsMajor(amountMinor, scale),
  }));
}

// Mirror the current review projection for display only. A draft's saved
// totals can predate an edit. Approval still sends the server's review keys.
export function reviewedRun(saved: Run, items: Payroll["runItems"]): Run {
  const preview = items?.[0];
  if (!items || !preview || preview.runId !== saved._id) return saved;
  const sum = (field: "netMinor" | "grossMinor") => {
    let total = 0;
    for (const item of items) {
      if (!Number.isSafeInteger(item[field]) || item.runId !== saved._id)
        return NaN;
      total += item[field];
      if (!Number.isSafeInteger(total)) return NaN;
    }
    return total;
  };
  return {
    ...saved,
    totalNet: preview.reviewNet,
    totalGross: preview.reviewGross,
    totalNetMinor: sum("netMinor"),
    totalGrossMinor: sum("grossMinor"),
  };
}
