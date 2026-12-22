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
import { formatExactMinorAmount, formatMoneyDisplay, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS as P } from "@/lib/permissions";
import { Attention } from "./Attention";
import { lowerGrid, ShowroomFrame, SoldCarsSkeleton } from "./Frame";
import { MonthRevenue } from "./MonthRevenue";
import { NewSale } from "./NewSale";
import { DashboardPanel, ReadFailure } from "./ReadFailure";
import { RecordsToCheck } from "./RecordsToCheck";
import { SoldCars } from "./SoldCars";
import { showroomLinks } from "./links";
import type { Payout } from "./types";
import { useShowroomClock } from "./useShowroomClock";
import { useShowroomReads } from "./useShowroomReads";
import { counted, dayAndMonth, weekday } from "./wording";

type Member = NonNullable<FunctionReturnType<typeof api.memberships.getMyMembership>>;
type OrgId = Id<"organizations">;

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
  const clock = useShowroomClock(timeZone);
  const { now, today } = clock;

  const owner = member.isSystemOwnerRole === true;
  const can = (permission: string) => owner || (member.permissions ?? []).includes(permission);
  const sales = can(P.VIEW_SALES);
  const leads = can(P.VIEW_LEADS);
  const vehicles = can(P.VIEW_VEHICLES);
  const reports = can(P.VIEW_REPORTS);
  const revenue = reports && can(P.VIEW_COST_PRICE);
  const liquidity = owner || (member.roleName?.trim().toUpperCase() === "MANAGER" && reports);
  const finance = can(P.VIEW_FINANCE);
  const reads = useShowroomReads(orgId, { sales, leads, vehicles, finance }, clock);

  // Without view:settings the dealership's timezone is unknown here. The server
  // always reads its calendar, so its day wins as soon as it has arrived.
  const header =
    reads.sold.state === "ready"
      ? {
          at: Date.UTC(reads.sold.data.current.year, reads.sold.data.current.month - 1, reads.sold.data.today),
          timeZone: "UTC",
          daysLeft: reads.sold.data.daysLeft,
        }
      : { at: now, timeZone, daysLeft: new Date(Date.UTC(today.year, today.month, 0)).getUTCDate() - today.day };
  // The same currency as another read states it, undefined while one still may, null when none can.
  const stated = [reads.stock, reads.payments].find((read) => read.state === "ready")?.data.currency;
  const mayBeStated = settings === undefined || [reads.stock, reads.payments].some((read) => read.state === "loading");
  const currency = settings ? settings.currency || "JOD" : (stated ?? (mayBeStated ? undefined : null));
  const separator = locale === "ar" ? "، " : ", ";

  const more = [
    { show: reports, href: showroomLinks.reports(orgId), label: t("Reports") },
    { show: sales, href: showroomLinks.deals(orgId), label: t("DealsTitle") },
    { show: finance, href: showroomLinks.receivables(orgId), label: t("ShowMoreReceivables") },
    { show: vehicles, href: showroomLinks.stock(orgId), label: t("ShowMoreStock") },
    { show: leads, href: showroomLinks.leads(orgId), label: t("ShowMoreLeads") },
    { show: can(P.VIEW_CUSTOMERS), href: showroomLinks.customers(orgId), label: t("Customers") },
  ].filter((link) => link.show);
  const attention = sales || leads || vehicles || finance;
  const records = <RecordsToCheck orgId={orgId} customers={can(P.VIEW_CUSTOMERS)} vehicles={vehicles} />;

  return (
    <ShowroomFrame className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <h1 className="flex flex-wrap items-baseline gap-x-2.5 text-lg font-medium">
          <span className="sr-only">{t("Dashboard")}</span>
          <span>
            {weekday(locale, header.at, header.timeZone)}
            {separator}
            {dayAndMonth(locale, header.at, header.timeZone)}
          </span>
          <span className="text-[0.9375rem] font-normal text-muted-foreground">
            {counted(wording, "ShowDaysLeft", header.daysLeft)}
          </span>
        </h1>
        {sales && can(P.CREATE_SALES) && settings !== undefined && (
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
            renderRevenue={(month) => revenue && <MonthRevenue orgId={orgId} month={month} currency={currency} />}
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
                  payments={reads.payments}
                  waiting={reads.waiting}
                  leads={reads.leads}
                  stock={reads.stock}
                  canConfirmPayout={can(P.CONFIRM_FINANCE_DISBURSEMENT)}
                  canDeliver={can(P.REGISTER_VEHICLE_HANDOVER)}
                  canAssignLeads={can(P.EDIT_LEADS) && can(P.VIEW_USERS)}
                  formatMoney={(amount, code) => formatMoneyDisplay(amount, code, locale)}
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
              <DashboardLiquidity key={orgId} orgId={orgId} now={now} canViewTransfers={finance} />
            </DashboardPanel>
          )}
        </div>
      )}

      {!attention && records}
      <MoreDetails links={more} />
    </ShowroomFrame>
  );
}
