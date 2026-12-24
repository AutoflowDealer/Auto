import type { ClosingReadinessCheckKey } from "@/lib/closingReadinessReasonCodes";
import { closingReasonText, type ClosingReadinessView } from "../DealClosingReadinessList";
import type { DealCockpitData } from "../DealStagePresentation";
import type { MoneyLocale } from "@/lib/moneyDisplay";
import { gapsInWords, type CostGap } from "./dealCostGaps";
import { fill, isolated, known, toName, type T } from "./dealPageText";
import type { DealSectionKey } from "./useDealSections";

export type RowAction = Readonly<{
  label: string;
  onPress: () => void;
  /** It only shows a section and does no step, so it is a row's button and never the page's main one. */
  opensOnly?: true;
}>;
export type MissingItem = Readonly<{
  id: string;
  title: string;
  done: boolean;
  detail?: string;
  action?: RowAction;
}>;
export type MissingList = Readonly<{ id: string; title: string; items: readonly MissingItem[] }>;

/** The checks that are one thing to a dealer are one row, with every reason on it. */
const CHECK_ROW: Record<ClosingReadinessCheckKey, string> = {
  DEAL_MODE_RETIRED: "DEAL_MODE_RETIRED",
  REMITTANCE_KNOWN: "REMITTANCE_KNOWN",
  CONFIGURED_FEES_RECORDED: "COSTS",
  CUSTODY_ON_LEDGER: "CUSTODY",
  CUSTODY_SETTLED: "CUSTODY",
  COSTS_CLOSABLE: "COSTS",
  HANDOVER_COSTS_PAID: "COSTS",
  FIRST_PAYMENT_RECORDED: "FIRST_PAYMENT",
  FIRST_PAYMENT_RECEIVED: "FIRST_PAYMENT",
  LEGAL_INVOICE_RECORDED: "LEGAL_INVOICE_RECORDED",
  FINANCING_RECONCILED: "FINANCING_RECONCILED",
  CUSTOMER_FINANCE_COMPANY_PAYMENT_CONFIRMED: "CUSTOMER_FINANCE_COMPANY_PAYMENT_CONFIRMED",
  RECOGNITION_PERIOD_OPEN: "RECOGNITION_PERIOD_OPEN",
  CUSTOMER_BALANCE_COVERED: "CUSTOMER_BALANCE_COVERED",
};

const COSTS = { section: "costs", label: "DealPageOpenCosts" } as const;
const FINANCE = { section: "finance", label: "DealPageOpenFinance" } as const;
/** Where a row is put right. A row with no place on this page keeps its reason and no button. */
const ROW_PLACE: Partial<Record<string, Readonly<{ section: DealSectionKey; label: string }>>> = {
  COSTS,
  CUSTODY: COSTS,
  // Only a cash deal has this check, and its balance approval is with its closing checks, in this section.
  CUSTOMER_BALANCE_COVERED: { section: "costs", label: "DealPageOpenBalance" },
  REMITTANCE_KNOWN: FINANCE,
  FIRST_PAYMENT: FINANCE,
  FINANCING_RECONCILED: FINANCE,
  CUSTOMER_FINANCE_COMPANY_PAYMENT_CONFIRMED: FINANCE,
};

type Links = Readonly<{
  /** Opens a section, for one that is on the page. */
  open: (section: DealSectionKey) => (() => void) | undefined;
  recordInvoice?: () => void;
}>;

function rowAction(t: T, row: string, links: Links): RowAction | undefined {
  if (row === "LEGAL_INVOICE_RECORDED") {
    return links.recordInvoice && { label: t("DealPageRecordInvoice"), onPress: links.recordInvoice };
  }
  const place = ROW_PLACE[row];
  const onPress = place && links.open(place.section);
  return onPress && { label: t(place.label), onPress, opensOnly: true };
}

/** The checks' ways of saying that a cost has no amount yet. */
const AMOUNT_MISSING: ReadonlySet<string | null | undefined> = new Set([
  "COSTS_AWAITING_ACTUAL", "HANDOVER_COSTS_NO_ACTUAL", "CONFIGURED_FEES_MISSING",
]);

/** Expected costs nobody recorded: the one by its name and what it should be, or how many. */
export function costsItem({ gaps, links, t, locale }: Readonly<{
  gaps: readonly CostGap[];
  links: Links;
  t: T;
  locale: MoneyLocale;
}>): MissingItem {
  const row = { id: "closing-COSTS", done: false, action: rowAction(t, "COSTS", links) };
  const [only] = gaps;
  if (!only || gaps.length > 1) {
    const detail = fill(t, "DealPageCostsCounted", { counted: gapsInWords(gaps, t, locale) });
    return { ...row, title: t("DealPageCheck_COSTS"), detail };
  }
  return {
    ...row,
    title: only.name,
    detail: only.expected === undefined
      ? t("DealPageCostNoAmount")
      : fill(t, "DealPageCostExpected", { amount: only.expected }),
  };
}

/**
 * The server's closing checks as rows. Before the handover only what is missing is listed; the handover's own check
 * (its accounting month cannot be known yet) is left out there, because the panel is already asking for the handover.
 */
export function closingItems({ readiness, failed, covered, beforeHandover, costGaps, links, locale, t }: Readonly<{
  readiness: ClosingReadinessView | undefined;
  failed: boolean;
  /** Checks the panel's sentence already covers. */
  covered: ReadonlySet<string>;
  beforeHandover: boolean;
  costGaps: readonly CostGap[];
  links: Links;
  locale: MoneyLocale;
  t: T;
}>): MissingItem[] {
  if (failed) {
    return [{ id: "closing-check", title: t("DealPageCloseCheckRow"), done: false, detail: t("DealPageCloseCheckFailed") }];
  }
  if (!readiness?.open) return [];
  if (readiness.checks.length === 0) {
    const why = closingReasonText(
      t, readiness.unavailableReasonCode, readiness.unavailableReasonParams, readiness.unavailableReason ?? t("DealPageCloseCheckFailed"),
    );
    const finance = links.open("finance");
    return [{
      id: "closing-check",
      title: t("DealPageCloseCheckRow"),
      done: false,
      detail: why.text,
      action: finance && { label: t("DealPageOpenFinance"), onPress: finance, opensOnly: true },
    }];
  }
  const rows = new Map<string, { done: boolean; reasons: string[] }>();
  for (const check of readiness.checks) {
    if (check.status === "NOT_APPLICABLE" || covered.has(check.key)) continue;
    const done = check.status === "READY";
    if (beforeHandover && (done || check.reasonCode === "RECOGNITION_HANDOVER_PENDING")) continue;
    // A key this build does not know yet is still a check, and still shown.
    const row = CHECK_ROW[check.key] ?? "UNKNOWN";
    const entry = rows.get(row) ?? { done: true, reasons: [] };
    if (!done && check.reason && !(costGaps.length > 0 && AMOUNT_MISSING.has(check.reasonCode ?? undefined))) {
      const said = known(t, `DealPageWhy_${check.reasonCode}`)
        ?? closingReasonText(t, check.reasonCode, check.reasonParams, check.reason).text;
      // Two checks can say the same thing about the costs.
      if (!entry.reasons.includes(said)) entry.reasons.push(said);
    }
    rows.set(row, { done: entry.done && done, reasons: entry.reasons });
  }
  return [...rows].map(([row, { done, reasons }]) => {
    const item: MissingItem = {
      id: `closing-${row}`,
      title: t(`DealPageCheck_${row}`),
      done,
      detail: reasons.length > 0 ? reasons.join(" ") : undefined,
      action: done ? undefined : rowAction(t, row, links),
    };
    if (row !== "COSTS" || done || costGaps.length === 0) return item;
    // The server says that amounts are missing; the costs themselves say which. Its other reasons stay.
    return reasons.length === 0
      ? costsItem({ gaps: costGaps, links, t, locale })
      : { ...item, detail: [`${gapsInWords(costGaps, t, locale)}.`, ...reasons].join(" ") };
  });
}

/** Who the finance company pays, while the server says it must be chosen before the close. */
export function routeItem({ deal, choose, t }: Readonly<{ deal: DealCockpitData; choose: (() => void) | undefined; t: T }>): MissingItem[] {
  if (!("supplierSettlementRouteRequired" in deal) || !deal.supplierSettlementRouteRequired) return [];
  const owner = deal.money?.parties.find((party) => party.party === "SUPPLIER")?.name || t("DealPageCarOwner");
  return [{
    id: "route",
    title: t("DealPageRouteQuestion"),
    done: false,
    detail: fill(t, "DealPageRouteDetail", { name: isolated(owner), toName: toName(owner) }),
    action: choose && { label: t("DealPageChoose"), onPress: choose },
  }];
}

const PAPER_DONE: ReadonlySet<string> = new Set(["VERIFIED", "WAIVED"]);
const PAPER_DETAIL: Readonly<Record<string, string>> = {
  VERIFIED: "DealPagePaperReady",
  WAIVED: "DealPagePaperReady",
  UPLOADED: "DealPagePaperToCheck",
  REJECTED: "DealPagePaperRejected",
};

export const isPaperMissing = (doc: DealCockpitData["documents"][number]) => doc.required && !PAPER_DONE.has(doc.status);

export function paperItems(documents: DealCockpitData["documents"], t: T): MissingItem[] {
  if (!documents.some(isPaperMissing)) return [];
  return documents
    .filter((doc) => doc.required)
    .map((doc) => ({
      id: `paper-${doc.ruleId}`,
      title: isolated(doc.name),
      done: PAPER_DONE.has(doc.status),
      detail: t(PAPER_DETAIL[doc.status] ?? "DealPagePaperMissing"),
    }));
}
