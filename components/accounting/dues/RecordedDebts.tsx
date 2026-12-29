import { useEffect, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { isLegacyCollectionRefundDisabled } from "@/lib/collectionRefund";
import { cn } from "@/lib/utils";
import { collectionLabel } from "../collections/collectionLabels";
import { money } from "../page/said";
import { customerHref, DebtActions, DebtLine, DebtList, PaidFromDeal } from "./DebtLine";
import { NOTHING_LEFT, whenDue, type DebtAct, type Left } from "./duesView";
import type { PersonShared } from "./PersonRow";

type Status = Doc<"receivables">["status"];
const STATUSES = ["OPEN", "PARTIALLY_PAID", "OVERDUE", "RESCHEDULED", "PAID", "CANCELLED", "REFUNDED"] as const satisfies readonly Status[];
/** Nothing is left to collect on these, whatever amount they carry. */
const SETTLED: ReadonlySet<Status> = new Set(["PAID", "CANCELLED", "REFUNDED"]);
const AT_ONCE = 25;

/** The debt of a window opened from this list, and who hears what is left on it. `null`: it left the list, and why is not known. */
export type Watched = Readonly<{ id: string; onNow: (now: Left | null) => void }>;

/**
 * Every debt that was recorded by hand or as an instalment, settled ones too. Invoices of sales are not among them,
 * so nothing here is added up. Its reads throw when they fail, so it stands inside a LoadBoundary.
 */
export function RecordedDebts({ orgId, said, onAct, seesCustomers, watched }: PersonShared & Readonly<{ seesCustomers: boolean; watched?: Watched }>) {
  const { t } = said;
  const [status, setStatus] = useState<Status | undefined>(undefined);
  const { results, status: reading, loadMore } = usePaginatedQuery(
    api.collections.listReceivables,
    { orgId, status },
    { initialNumItems: AT_ONCE },
  );
  useEffect(() => {
    if (!watched || reading === "LoadingFirstPage") return;
    const row = results.find(({ _id }) => _id === watched.id);
    if (!row) return watched.onNow(null);
    const amount = row.outstandingAmount;
    watched.onNow(SETTLED.has(row.status) ? NOTHING_LEFT : { amount, words: money(said, amount) });
  });
  // SCRUM-760 ruling 11: the server refuses this refund during the pilot, so it is not offered, and the reason is said once.
  const refundOff = isLegacyCollectionRefundDisabled();
  return (
    <div className="space-y-3">
      <Select value={status ?? "ALL"} onValueChange={(value) => setStatus(STATUSES.find((one) => one === value))}>
        <SelectTrigger aria-label={t("DuesStatus")} className="min-h-11 w-full max-w-[240px] rounded-full bg-(--show-page) px-[18px] text-base">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {["ALL", ...STATUSES].map((one) => (
            <SelectItem key={one} value={one}>
              {collectionLabel(t, one)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {results.length > 0 && (
        <DebtList>
          {results.map((row) => {
            const open = row.outstandingAmount > 0 && !SETTLED.has(row.status);
            // The server refuses every payment and cheque on a debt that carries a sale, and accepts a new date for it.
            const ofSale = open && row.saleId !== undefined;
            const acts: DebtAct[] = [
              ...(open && !ofSale ? (["payment", "cheque"] as const) : []),
              ...(open ? (["date"] as const) : []),
              ...(refundOff ? [] : (["refund"] as const)),
            ];
            const buttons = onAct && acts.length > 0 && <DebtActions debt={row} acts={acts} onAct={onAct} said={said} />;
            return (
              <DebtLine
                key={row._id}
                title={<bdi>{row.customerName}</bdi>}
                about={[row.title, collectionLabel(t, row.sourceType), row.vehicleLabel]}
                state={collectionLabel(t, row.status)}
                when={whenDue(said, { dueDate: row.dueDate })}
                amount={row.outstandingAmount}
                original={row.originalAmount}
                said={said}
              >
                {ofSale ? (
                  <>
                    <PaidFromDeal customerHref={seesCustomers ? customerHref(orgId, row.customerId) : undefined} said={said} />
                    {buttons}
                  </>
                ) : (
                  buttons
                )}
              </DebtLine>
            );
          })}
        </DebtList>
      )}
      <div role="status">
        {reading === "LoadingFirstPage" || reading === "LoadingMore" ? (
          <>
            <span className="sr-only">{t("DuesListReading")}</span>
            <div aria-hidden className={cn(skeletonBar, "h-5 w-3/5")} />
          </>
        ) : (
          reading === "Exhausted" && results.length === 0 && <p>{t(status ? "DuesListNone" : "DuesListEmpty")}</p>
        )}
      </div>
      {reading === "CanLoadMore" && (
        <button type="button" onClick={() => loadMore(AT_ONCE)} className={outlineButton}>
          {t("LoadMore")}
        </button>
      )}
      {onAct && refundOff && results.length > 0 && <p className="text-[0.9375rem] text-muted-foreground">{t("DuesRefundOff")}</p>}
    </div>
  );
}
