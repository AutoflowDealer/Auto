"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DashboardLiquidity } from "@/components/dashboard/DashboardLiquidity";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { formatExactMinorAmount, formatMoneyAmount, formatMoneyDisplay, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS as P } from "@/lib/permissions";
import { Attention } from "./Attention";
import { lowerGrid, ShowroomFrame, SoldCarsSkeleton } from "./Frame";
import { NewSale } from "./NewSale";
import { DashboardPanel, ReadFailure } from "./ReadFailure";
import { RecordsToCheck } from "./RecordsToCheck";
import { SoldCars } from "./SoldCars";
import { showroomLinks } from "./links";
import type { Payout, SoldMonth } from "./types";
import { useShowroomClock } from "./useShowroomClock";
import { useShowroomReads } from "./useShowroomReads";
import { counted, dayAndMonth, weekday } from "./wording";

type Member = NonNullable<FunctionReturnType<typeof api.memberships.getMyMembership>>;
type OrgId = Id<"organizations">;

/**
 * The month's recognised revenue, exactly as the sales report states it. No
 * figure at all when the report withholds it, and never a silent partial one.
 */
function MonthRevenue({ orgId, month, currency }: { orgId: OrgId; month: SoldMonth; currency: string | null }) {
  const { t, locale } = useLanguage();
  const report = useQuery(api.reports.getSalesAndProfitReport, {
    orgId,
    startDate: month.start,
    endDate: month.end,
  });
  if (report === null) return null;
  if (report === undefined)
    return <div aria-hidden className="h-7 w-20 animate-pulse rounded-full bg-(--show-idle)/60 motion-reduce:animate-none" />;
  return (
    <div>
      <p className="text-xl font-semibold leading-snug rtl:font-bold @min-[960px]:text-2xl">
        <span className="sr-only">{t("ShowMonthRevenue")} </span>
        <bdi dir="ltr">{formatMoneyAmount(report.totalRevenue, currency ?? "JOD")}</bdi>
        {currency && (
          <>
            {" "}
            <small className="text-sm font-normal text-muted-foreground">{moneyDisplayLabel(currency, locale)}</small>
          </>
        )}
      </p>
      {report.unknownMarginSaleCount > 0 && (
        <p className="text-sm text-(--show-amber-text)">{t("ShowRevenueIncomplete")}</p>
      )}
    </div>
  );
}

/** One deal's selling price from the deal's own read model; nothing when it is withheld. */
function DealPrice({ orgId, applicationId, separator }: {
  orgId: OrgId;
  applicationId: Payout["applicationId"];
  separator: string;
}) {
  const { locale } = useLanguage();
  const figures = useQuery(api.dealListRow.figures, { orgId, deal: { kind: "APPLICATION", applicationId } });
  if (!figures || figures.sellingPriceMinor === null || figures.currency === null) return null;
  return (
    <>
      {separator}
      <bdi className="whitespace-nowrap">
        {formatExactMinorAmount(figures.sellingPriceMinor, figures.currency)} {moneyDisplayLabel(figures.currency, locale)}
      </bdi>
    </>
  );
}

/** Plain ways to the pages that hold what this dashboard no longer repeats. */
function MoreDetails({ links }: { links: { href: string; label: string }[] }) {
  const { t } = useLanguage();
  if (links.length === 0) return null;
  return (
    <nav aria-label={t("ShowMore")} className="flex flex-wrap items-center gap-x-5 border-t pt-2 text-sm">
      {links.map(({ href, label }) => (
        <Link
          key={href}
          prefetch={false}
          href={href}
          className="flex min-h-11 min-w-11 items-center text-muted-foreground underline decoration-(--show-pill) underline-offset-4 hover:text-foreground"
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}

export function ShowroomDashboard({ orgId, member }: Readonly<{ orgId: OrgId; member: Member }>) {
  const wording = useLanguage();
  const { t, locale } = wording;
  const settings = useOrgSettings();
  const timeZone = resolveOrgTimeZone(settings?.timezone);
  const { now, today, refreshKey } = useShowroomClock(timeZone);

  const owner = member.isSystemOwnerRole === true;
  const can = (permission: string) => owner || (member.permissions ?? []).includes(permission);
  const sales = can(P.VIEW_SALES);
  const leads = can(P.VIEW_LEADS);
  const vehicles = can(P.VIEW_VEHICLES);
  const reports = can(P.VIEW_REPORTS);
  const revenue = reports && can(P.VIEW_COST_PRICE);
  const liquidity = owner || (member.roleName?.trim().toUpperCase() === "MANAGER" && reports);
  const reads = useShowroomReads(orgId, { sales, leads, vehicles }, refreshKey);

  const daysLeft = new Date(Date.UTC(today.year, today.month, 0)).getUTCDate() - today.day;
  // Without settings access the currency is unknown, so the figure stands without a label.
  const currency = settings ? settings.currency || "JOD" : null;
  const separator = locale === "ar" ? "، " : ", ";

  const more = [
    { show: reports, href: showroomLinks.reports(orgId), label: t("Reports") },
    { show: sales, href: showroomLinks.deals(orgId), label: t("DealsTitle") },
    { show: can(P.VIEW_FINANCE), href: showroomLinks.receivables(orgId), label: t("ShowMoreReceivables") },
    { show: vehicles, href: showroomLinks.stock(orgId), label: t("ShowMoreStock") },
    { show: leads, href: showroomLinks.leads(orgId), label: t("ShowMoreLeads") },
    { show: can(P.VIEW_CUSTOMERS), href: showroomLinks.customers(orgId), label: t("Customers") },
  ].filter((link) => link.show);
  const attention = sales || leads || vehicles;
  const records = <RecordsToCheck orgId={orgId} customers={can(P.VIEW_CUSTOMERS)} vehicles={vehicles} />;

  return (
    <ShowroomFrame className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <h1 className="flex flex-wrap items-baseline gap-x-2.5 text-lg font-medium">
          <span className="sr-only">{t("Dashboard")}</span>
          <span>
            {weekday(locale, now, timeZone)}
            {separator}
            {dayAndMonth(locale, now, timeZone)}
          </span>
          <span className="text-[0.9375rem] font-normal text-muted-foreground">
            {counted(wording, "ShowDaysLeft", daysLeft)}
          </span>
        </h1>
        {can(P.CREATE_SALES) && settings !== undefined && (
          <NewSale orgId={orgId} enabledTypes={settings?.enabledPaymentTypes ?? ["CASH", "INSTALLMENT"]} />
        )}
      </header>

      {!attention && !liquidity && more.length === 0 && <p>{t("NoPermissionDashboard")}</p>}

      {reads.sold.state === "loading" && <SoldCarsSkeleton />}
      {reads.sold.state === "failed" && (
        <ReadFailure widget="dashboard-sold-cars" label={t("VehiclesSold")} read={reads.sold} />
      )}
      {reads.sold.state === "ready" && (
        <DashboardPanel label={t("VehiclesSold")}>
          <SoldCars
            orgId={orgId}
            data={reads.sold.data}
            deliveries={reads.waiting.state === "ready" ? reads.waiting.data.deliveries.items : []}
            timeZone={timeZone}
            renderRevenue={(month) =>
              revenue && (
                <OptionalWidgetBoundary
                  widget="dashboard-month-revenue"
                  fallback={<p className="text-sm text-muted-foreground">{t("FigureUnavailable")}</p>}
                >
                  <MonthRevenue orgId={orgId} month={month} currency={currency} />
                </OptionalWidgetBoundary>
              )
            }
          />
        </DashboardPanel>
      )}

      {(attention || liquidity) && (
        <div className={lowerGrid}>
          {attention && (
            <div className="min-w-0">
              <DashboardPanel label={t("ShowAttention")}>
                <Attention
                  orgId={orgId}
                  timeZone={timeZone}
                  now={now}
                  waiting={reads.waiting}
                  leads={reads.leads}
                  stock={reads.stock}
                  canConfirmPayout={can(P.CONFIRM_FINANCE_DISBURSEMENT)}
                  canDeliver={can(P.REGISTER_VEHICLE_HANDOVER)}
                  canAssignLeads={can(P.EDIT_LEADS) && can(P.VIEW_USERS)}
                  formatAsking={(amount, code) => formatMoneyDisplay(amount, code, locale)}
                  renderPrice={(applicationId, before) => (
                    <OptionalWidgetBoundary widget="dashboard-deal-price">
                      <DealPrice orgId={orgId} applicationId={applicationId} separator={before} />
                    </OptionalWidgetBoundary>
                  )}
                />
              </DashboardPanel>
              <div className="mt-2">{records}</div>
            </div>
          )}
          {liquidity && (
            <DashboardPanel label={t("ShowCash")}>
              <DashboardLiquidity orgId={orgId} canViewTransfers={can(P.VIEW_FINANCE)} />
            </DashboardPanel>
          )}
        </div>
      )}

      {!attention && records}
      <MoreDetails links={more} />
    </ShowroomFrame>
  );
}
