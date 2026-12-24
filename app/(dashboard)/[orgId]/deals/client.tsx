"use client";

import { useCallback, useMemo } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DealsListView } from "@/components/deals/DealsListView";
import { DealRowFiguresContext } from "@/components/deals/dealFigures";
import { dealsPaging, mergeDealRows } from "@/components/deals/dealRows";
import type { DealRow, RowFigures } from "@/components/deals/dealTypes";
import { ListBones } from "@/components/deals/ListBones";
import { SoldCars } from "@/components/deals/SoldCars";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { usePermissions } from "@/hooks/use-permissions";
import { useCurrency } from "@/hooks/useCurrency";
import { formatExactMinorAmount } from "@/lib/moneyDisplay";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";

const PAGE = 100;

/**
 * One row's cockpit facts (`dealListRow.figures`), subscribed only once the
 * row is near the viewport. Per row rather than batched: a change to one deal
 * re-runs that deal's read alone.
 */
function useLiveRowFigures(row: DealRow, enabled: boolean): RowFigures {
  const { activeOrgId } = useOrg();
  const deal =
    row.source.kind === "APPLICATION"
      ? { kind: "APPLICATION" as const, applicationId: row.source.id as Id<"financeApplications"> }
      : { kind: "SALE" as const, saleId: row.source.id as Id<"sales"> };
  return useQuery(api.dealListRow.figures, enabled && activeOrgId ? { orgId: activeOrgId, deal } : "skip");
}

/**
 * Two paginated sources, one list: financed deals from `applications.list`
 * and cash deals from `sales.list` (a sale carrying an `applicationId` is a
 * financed deal already listed by its application and is dropped in the
 * merge). Both paginate on the server; "load more" advances both, and every
 * count is a count of loaded rows while either can load more. Each row's
 * cockpit facts (photo, step, price, net profit) are read per row by
 * `useLiveRowFigures`.
 */
function OpenDeals({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const currency = useCurrency();
  const applications = usePaginatedQuery(api.applications.list, { orgId }, { initialNumItems: PAGE });
  const sales = usePaginatedQuery(api.sales.list, { orgId }, { initialNumItems: PAGE });

  const rows = useMemo(() => {
    if (applications.status === "LoadingFirstPage" || sales.status === "LoadingFirstPage") return undefined;
    return mergeDealRows(applications.results, sales.results, orgId, t, currency.format);
  }, [orgId, applications.results, applications.status, sales.results, sales.status, t, currency]);

  // The same label the list's sale prices carry, so one column never mixes "JOD" and "دينار اردني".
  const formatMinor = useCallback(
    (amountMinor: number, code: string) =>
      `${formatExactMinorAmount(amountMinor, code)} ${code === currency.code ? currency.displayLabel : code}`,
    [currency.code, currency.displayLabel]
  );

  return (
    <DealRowFiguresContext.Provider value={useLiveRowFigures}>
      <DealsListView
        rows={rows}
        paging={{
          ...dealsPaging([applications.status, sales.status]),
          onLoadMore: () => {
            if (applications.status === "CanLoadMore") applications.loadMore(PAGE);
            if (sales.status === "CanLoadMore") sales.loadMore(PAGE);
          },
        }}
        t={t}
        locale={locale}
        formatMinor={formatMinor}
      />
    </DealRowFiguresContext.Provider>
  );
}

const tab =
  "inline-flex min-h-11 items-center rounded-full border px-5 font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)";

/** The page: open deals, or the sold cars. Which one is in the address, so a link and Back both keep it. */
export function DealsListClient() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  const { hasPermission } = usePermissions();
  const view = useSearchParams().get("view") === "sold" ? "SOLD" : "OPEN";
  const views = [
    ["OPEN", t("DealsViewOpen"), `/${activeOrgId}/deals`],
    ["SOLD", t("DealsViewSold"), `/${activeOrgId}/deals?view=sold`],
  ] as const;

  return (
    <PageFrame className="space-y-6">
      <PageHead
        title={t("DealsTitle")}
        note={t(view === "SOLD" ? "DealsSoldNote" : "DealsNote")}
        action={
          activeOrgId && hasPermission(PERMISSIONS.CREATE_SALES) ? (
            <Link href={`/${activeOrgId}/sales`} className={outlineButton}>
              {t("DealsNewSale")}
            </Link>
          ) : null
        }
      />
      {activeOrgId && (
        <nav aria-label={t("DealsViews")} className="flex flex-wrap gap-2">
          {views.map(([id, label, href]) => (
            <Link
              key={id}
              href={href}
              aria-current={id === view ? "page" : undefined}
              className={cn(
                tab,
                id === view
                  ? "border-foreground bg-foreground text-(--show-page)"
                  : "border-(--show-pill) hover:border-foreground"
              )}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
      {!activeOrgId ? (
        <ListBones loading={t("LoadingDeals")} withPanel />
      ) : view === "SOLD" ? (
        <LoadBoundary key="SOLD" failed={t("DealsSoldFailed")}>
          <SoldCars orgId={activeOrgId} />
        </LoadBoundary>
      ) : (
        <LoadBoundary key="OPEN" failed={t("DealsFailed")}>
          <OpenDeals orgId={activeOrgId} />
        </LoadBoundary>
      )}
    </PageFrame>
  );
}
