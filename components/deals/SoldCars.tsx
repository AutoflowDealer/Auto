"use client";

import { useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { QuoteDialog } from "@/components/sales/QuoteDialog";
import { SaleDialog } from "@/components/sales/SaleDialog";
import { SaleTrailDialog } from "@/components/sales/SaleTrailDialog";
import { NativeSelect } from "@/components/tasks/TaskFields";
import { usePermissions } from "@/hooks/use-permissions";
import { useCurrency } from "@/hooks/useCurrency";
import { useTableControls, type SortDir } from "@/hooks/useTableControls";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { DeleteSaleDialog } from "./DeleteSaleDialog";
import { ListBones } from "./ListBones";
import { EmptyNote, SearchBox } from "./ListTools";
import { MoreRows } from "./MoreRows";
import { SoldRow, type SoldActions, type SoldSale } from "./SoldRow";

const PAGE = 25;

type StatusFilter = "ALL" | SoldSale["status"];
const STATUSES = [
  ["ALL", "SoldAnyStatus"],
  ["COMPLETED", "SoldCompleted"],
  ["PENDING", "SoldPending"],
  ["CANCELLED", "SoldCancelled"],
] as const satisfies readonly (readonly [StatusFilter, string])[];

/** "ADDED" is the server's own order. The others sort the rows on the page. */
const SORTS = [
  { id: "ADDED", label: "SoldSortAdded" },
  { id: "DATE_DESC", label: "SoldSortDateDesc", key: "date", dir: "desc" },
  { id: "DATE_ASC", label: "SoldSortDateAsc", key: "date", dir: "asc" },
  { id: "PRICE_DESC", label: "SoldSortPriceDesc", key: "price", dir: "desc" },
  { id: "PRICE_ASC", label: "SoldSortPriceAsc", key: "price", dir: "asc" },
  { id: "STATUS_ASC", label: "SoldSortStatusAsc", key: "status", dir: "asc" },
  { id: "STATUS_DESC", label: "SoldSortStatusDesc", key: "status", dir: "desc" },
] as const satisfies readonly { id: string; label: string; key?: string; dir?: SortDir }[];

const select =
  "min-h-11 w-full rounded-full border border-(--show-pill) bg-(--show-page) ps-4 py-1 font-bold focus-visible:outline-2 focus-visible:outline-(--show-accent-text) dark:[color-scheme:dark]";

/** What is open over the list: one thing at a time. */
type Dialogs =
  | Readonly<{ kind: "QUOTE" }>
  | Readonly<{ kind: "EDIT" | "DELETE" | "TRAIL"; sale: SoldSale }>;

/** Every recorded sale, with all that can be done with one. */
export function SoldCars({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { format } = useCurrency();
  const { hasPermission } = usePermissions();
  const sales = usePaginatedQuery(api.sales.list, { orgId }, { initialNumItems: PAGE });
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const { search, setSearch, sortKey, sortDir, setSort, rows } = useTableControls<SoldSale>({
    data: sales.results,
    searchFields: (sale) => [sale.customerName, sale.vehicleSummary, sale.salespersonName, sale.vehicleVin],
    sortAccessors: {
      date: (sale) => sale.saleDate,
      price: (sale) => sale.salePrice,
      status: (sale) => sale.status,
    },
    pagination: { status: sales.status, loadMore: sales.loadMore, batchSize: PAGE },
  });

  const close = () => setDialog(null);
  const actions: SoldActions = {
    onTrail: (sale) => setDialog({ kind: "TRAIL", sale }),
    onPrint: (sale) => window.open(`/${orgId}/sales/${sale._id}/print`, "_blank"),
    // The server checks the same two permissions again (sales.update, sales.softDelete).
    onEdit: hasPermission(PERMISSIONS.EDIT_SALES) ? (sale) => setDialog({ kind: "EDIT", sale }) : undefined,
    onDelete: hasPermission(PERMISSIONS.DELETE_SALES) ? (sale) => setDialog({ kind: "DELETE", sale }) : undefined,
  };
  const complete = sales.status === "Exhausted";
  const shown = (rows ?? []).filter((sale) => status === "ALL" || sale.status === status);
  const sort =
    SORTS.find((option) => "key" in option && option.key === sortKey && option.dir === sortDir) ?? SORTS[0];

  function changeSort(id: string) {
    const next = SORTS.find((option) => option.id === id);
    if (next && "key" in next) setSort(next.key, next.dir);
    else setSort(undefined);
  }

  function changeStatus(id: string) {
    setStatus(STATUSES.find(([value]) => value === id)?.[0] ?? "ALL");
  }

  function emptyText(): string {
    const filtered = sales.results.length > 0;
    if (filtered) return t(complete ? "SoldNoMatch" : "SoldNoMatchLoaded");
    return t(complete ? "SoldEmpty" : "SoldEmptyLoaded");
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox label={t("SoldSearch")} hint={t("SoldSearchHint")} value={search} onChange={setSearch} />
        <div className="flex-[1_1_9rem] @min-[640px]:max-w-48">
          <NativeSelect
            aria-label={t("SoldStatusFilter")}
            value={status}
            onChange={changeStatus}
            options={STATUSES.map(([id, label]) => [id, t(label)] as const)}
            className={select}
          />
        </div>
        <div className="flex-[1_1_9rem] @min-[640px]:max-w-60">
          <NativeSelect
            aria-label={t("SoldSort")}
            value={sort.id}
            onChange={changeSort}
            options={SORTS.map(({ id, label }) => [id, t(label)] as const)}
            className={select}
          />
        </div>
        <button type="button" onClick={() => setDialog({ kind: "QUOTE" })} className={cn(outlineButton, "px-4")}>
          {t("CreateQuote")}
        </button>
      </div>

      {sales.status === "LoadingFirstPage" ? (
        <ListBones loading={t("SoldLoading")} />
      ) : (
        <div>
          {shown.length === 0 ? (
            <EmptyNote title={emptyText()} />
          ) : (
            <ul aria-label={t("DealsViewSold")} className="border-t">
              {shown.map((sale) => (
                <SoldRow
                  key={sale._id}
                  sale={sale}
                  dealHref={`/${orgId}/sales/${sale._id}/deal`}
                  price={format(sale.salePrice)}
                  actions={actions}
                  t={t}
                  locale={locale}
                />
              ))}
            </ul>
          )}
          <MoreRows
            loaded={sales.results.length}
            paging={{
              complete,
              canLoadMore: sales.status === "CanLoadMore",
              loadingMore: sales.status === "LoadingMore",
              onLoadMore: () => sales.loadMore(PAGE),
            }}
            t={t}
          />
        </div>
      )}

      {dialog?.kind === "QUOTE" && <QuoteDialog open onOpenChange={(open) => !open && close()} />}
      {dialog?.kind === "EDIT" && <SaleDialog open onOpenChange={(open) => !open && close()} sale={dialog.sale} />}
      {dialog?.kind === "DELETE" && <DeleteSaleDialog orgId={orgId} sale={dialog.sale} onClose={close} />}
      <SaleTrailDialog
        saleId={dialog?.kind === "TRAIL" ? dialog.sale._id : null}
        open={dialog?.kind === "TRAIL"}
        onOpenChange={(open) => !open && close()}
      />
    </>
  );
}
