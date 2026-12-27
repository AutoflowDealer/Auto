"use client";
import { useQuery } from "convex/react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { PartGroup } from "./PartFrame";

/** The server stops counting here (convex/siteVisitors.ts, getOrgVisitorOverview). */
const MOST_VISITORS = 5000;
const SHOWN_SOURCES = 4;

/** The labels the server writes itself; the others are names of places, shown as they are. */
const SOURCE_KEY: Readonly<Record<string, string>> = { Direct: "SiteSourceDirect", "Internal navigation": "SiteSourceInside" };

export function Visitors({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const seen = useQuery(api.siteVisitors.getOrgVisitorOverview, { orgId });
  if (seen === undefined)
    return (
      <PartGroup title={t("SiteVisitors")}>
        <p role="status" className="sr-only">
          {t("SiteVisitorsLoading")}
        </p>
        <div aria-hidden className="space-y-3 pt-4">
          <div className={cn(skeletonBar, "h-4 w-3/5")} />
          <div className={cn(skeletonBar, "h-4 w-2/5")} />
        </div>
      </PartGroup>
    );
  const { newVisitors7d: people, topTrafficSources, topPages } = seen;
  const sources = topTrafficSources.slice(0, SHOWN_SOURCES);
  const most = Math.max(...sources.map(({ count }) => count), 1);
  const key = people >= MOST_VISITORS ? "SiteVisitorsAtLeast" : "SiteVisitorsNew";
  return (
    <PartGroup title={t("SiteVisitors")}>
      <p className="pt-3 font-bold">
        {people === 0 ? t("SiteVisitorsNone") : interpolate(t(key), { n: people.toLocaleString("en") })}
      </p>
      {sources.length > 0 && (
        <>
          <p className="mt-3">{t("SiteSources")}</p>
          <ul className="mt-2 space-y-2.5">
            {sources.map(({ label, count }) => (
              <li key={label} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1">
                <bdi className="[overflow-wrap:anywhere]">{Object.hasOwn(SOURCE_KEY, label) ? t(SOURCE_KEY[label]) : label}</bdi>
                <b>{count.toLocaleString("en")}</b>
                {/* The bar only repeats the figure over it. */}
                <span aria-hidden className="col-span-full h-2.5 rounded bg-(--show-idle)">
                  <span
                    className={cn("block h-full min-w-1.5 rounded", count === most ? "bg-(--show-accent)" : "bg-foreground")}
                    style={{ width: `${(count / most) * 100}%` }}
                  />
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[0.9375rem] text-muted-foreground">{t("SiteSourcesNote")}</p>
        </>
      )}
      {topPages.length > 0 && (
        <ClosedRows className="mt-4">
          <ClosedRow title={t("SitePages")}>
            <ul className="space-y-1.5">
              {topPages.map(({ path, count }) => (
                <li key={path} className="flex justify-between gap-4">
                  <bdi className="min-w-0">{path === "/" ? t("SitePageHome") : path}</bdi>
                  <b>{count.toLocaleString("en")}</b>
                </li>
              ))}
            </ul>
          </ClosedRow>
        </ClosedRows>
      )}
    </PartGroup>
  );
}
