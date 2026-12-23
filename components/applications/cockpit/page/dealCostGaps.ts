import type { MoneyLocale } from "@/lib/moneyDisplay";
import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import { feeTypeLabelKey } from "../handoverCosts/constants";
import { counted, fill, isolated, type T } from "./dealPageText";

/** A cost the deal expects and nobody has put an amount on. `expected` is absent when the server gives no figure. */
export type CostGap = Readonly<{ name: string; expected?: string; isExecutionFee?: boolean }>;

type CostsPanel = DealCockpitViewProps["handoverCosts"];

/** A cost by its own words, else by its kind. The system's code for the kind is never shown. */
export function costName(cost: Readonly<{ description?: string; feeType: string }>, t: T): string {
  const description = cost.description?.trim();
  return description ? isolated(description) : t(feeTypeLabelKey(cost.feeType));
}

/** Every cost the server lists without an amount: a line, the execution fee, or one the company's rules expect. */
export function unrecordedCosts(panel: CostsPanel, t: T): readonly CostGap[] {
  const costs = panel?.costs;
  if (!costs) return [];
  const spell = (minor: number | null | undefined, currency: string | undefined) =>
    typeof minor === "number" && currency !== undefined ? panel.money(minor, currency) : undefined;

  const fee = costs.executionFee;
  const executionFee = t("DealPageExecutionFee");
  const gaps: CostGap[] = costs.lines
    .filter((line) => line.actualAmountMinor === undefined && line.status !== "VOID")
    .map((line) => ({
      name: costName(line, t),
      expected: spell(line.estimatedAmountMinor, line.currency),
      isExecutionFee: line._id === fee?.boundFeeId || line.description?.trim() === executionFee,
    }));
  // Once it is linked to a line, that line is the one that waits for the amount.
  if (fee?.unrecorded && fee.boundFeeId === null) {
    gaps.push({
      name: executionFee,
      expected: spell(fee.withheld ? null : fee.expectedMinor, costs.expected?.currency ?? panel.denomination?.code),
      isExecutionFee: true,
    });
  }
  for (const row of costs.expected?.rows ?? []) {
    if (row.actual === null) {
      gaps.push({ name: costName(row, t), expected: spell(row.expectedAmountMinor, costs.expected?.currency) });
    }
  }
  return gaps;
}

/** The gaps in a few words: the one cost by name, or how many. */
export function gapsInWords(gaps: readonly CostGap[], t: T, locale: MoneyLocale): string {
  const [only] = gaps;
  if (!only || gaps.length !== 1) return counted(t, locale, "DealPageCostsMissing", gaps.length);
  return only.isExecutionFee ? t("DealPageExecutionFeeMissing") : fill(t, "DealPageCostMissing", { name: only.name });
}
