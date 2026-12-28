"use client";
import { MarketNotice } from "@/components/marketplace/requests/MarketTop";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { ShortList } from "./OrderLists";
import { Facts, TEXT_TONES, type OrdersPage } from "./OrderRowItem";
import { canCollect, notPosted, type Cost, type CostList } from "./orderRows";
import { minorText, supplierText, totalText, type Said, type Tone } from "./orderWords";
import type { Read } from "./useSourcingReads";

const TONES: Record<Cost["status"], Tone> = { OPEN: "warning", PARTIALLY_RECOVERED: "warning", RECOVERED: "good", REVERSED: "quiet" };

/** What is left, or that nothing is. Older costs than the newest 200 are not in the list, so a cut list says "at least". */
function summaryOf({ items, complete }: CostList, said: Said): string {
  const { t } = said;
  // A cancelled cost is owed by nobody, and it did not come back either.
  const standing = items.filter(({ status }) => status !== "REVERSED");
  const left = standing.filter(({ remainingMinor }) => remainingMinor > 0);
  const amount = totalText(said, left.map(({ remainingMinor, currency }) => ({ minor: remainingMinor, currency })));
  if (amount) return interpolate(t(complete ? "OrdCostsLeft" : "OrdCostsAtLeast"), { amount });
  if (!complete) return t("OrdCostsCut");
  return t(standing.length === 0 ? "OrdCostsNone" : "OrdCostsBack");
}

/** What we paid on a supplier's car and the supplier pays back. */
export function SupplierCosts({ costs, page }: Readonly<{ costs: Read<CostList>; page: OrdersPage }>) {
  const { said } = page;
  const { t } = said;
  if (costs.state === "failed")
    return (
      <div className="border-b py-4">
        <MarketNotice text={t("OrdFailCosts")}>
          <button type="button" onClick={costs.retry} className={outlineButton}>{t("WorkRetry")}</button>
        </MarketNotice>
      </div>
    );
  const list = costs.state === "ready" ? costs.data : null;
  return (
    <ClosedRow title={t("OrdCosts")} summary={list ? summaryOf(list, said) : t("OrdCostsWait")}>
      <p className="text-muted-foreground">{t("OrdCostsNote")}</p>
      {list && !list.complete && <p className="font-bold">{t("OrdCostsCut")}</p>}
      {list && (
        <ShortList lines={list.items} more={t("OrdShowMore")}>
          {(cost) => <CostLine key={cost._id} cost={cost} page={page} />}
        </ShortList>
      )}
    </ClosedRow>
  );
}

function CostLine({ cost, page }: Readonly<{ cost: Cost; page: OrdersPage }>) {
  const { said, canPay, onAsk } = page;
  const { t } = said;
  const isCollectible = canCollect(cost);
  const isUnheard = page.isUnheard(cost._id);
  const waits = cost.status !== "REVERSED" && cost.sourcePostingState !== "POSTED";
  const money = (minor: number) => minorText(said, minor, cost.currency);
  return (
    <li className="space-y-3 border-b px-1 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-5">
        <div className="min-w-0">
          <h3 className="font-bold"><bdi>{cost.expenseTitle?.trim() || t("OrdCostNoName")}</bdi></h3>
          <p className="text-[0.9375rem] text-muted-foreground">
            {cost.vehicleLabel && <><bdi>{cost.vehicleLabel}</bdi>{said.locale === "ar" ? "، " : ", "}</>}
            <bdi>{supplierText(cost, said)}</bdi>
          </p>
        </div>
        <p className={cn("text-[0.9375rem] font-semibold", TEXT_TONES[TONES[cost.status]])}>{t(`OrdCost_${cost.status}`)}</p>
      </div>
      <Facts
        facts={[
          [t("OrdCostDue"), money(cost.amountDueMinor)],
          [t("OrdCostBack"), money(cost.amountRecoveredMinor)],
          // Nobody owes a cancelled cost, so nothing of it is left.
          [t("OrdCostLeft"), cost.status !== "REVERSED" && money(cost.remainingMinor)],
        ]}
      />
      {waits && <p className="text-muted-foreground">{t(notPosted(cost))}</p>}
      {/* A receipt that waits for its answer may be why nothing is left, so its button stays. */}
      {canPay && (isCollectible || isUnheard) && (
        <button type="button" aria-haspopup="dialog" onClick={() => onAsk({ kind: "collect", key: cost._id })} className={outlineButton}>
          {t(isUnheard ? "OrdBackAgain" : "OrdCollect")}
        </button>
      )}
      {isCollectible && !canPay && <p className="text-muted-foreground">{t("OrdCostOther")}</p>}
    </li>
  );
}
