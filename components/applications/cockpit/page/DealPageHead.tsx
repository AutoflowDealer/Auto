import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CarShape, carShapeFor } from "@/components/page-kit/CarShape";
import type { MoneyLocale } from "@/lib/moneyDisplay";
import type { DealCockpitData } from "../DealStagePresentation";
import { isCashDeal } from "./dealPageJourney";
import { companyName, fill, isolated, type T } from "./dealPageText";

/** The car, who is buying it, who pays for it, and the deal's number: the four things that name a deal. */
export function DealPageHead({ deal, number, backHref, menu, locale, t }: Readonly<{
  deal: DealCockpitData;
  /** The issued deal number; null for a deal that has none yet, which then shows none. */
  number: string | null;
  backHref: string | undefined;
  menu: ReactNode;
  locale: MoneyLocale;
  t: T;
}>) {
  const profile = deal.vehicle?.profile ?? null;
  const car = profile
    ? [profile.make, profile.model, profile.year].filter(Boolean).join(" ")
    : deal.vehicle?.label;
  const facts = [deal.customer?.name ? isolated(deal.customer.name) : null];
  if (isCashDeal(deal)) facts.push(t("DealPageCashSale"));
  else if (deal.financeCompanyName) {
    facts.push(fill(t, "DealPageFinancedBy", { company: companyName(deal.financeCompanyName, locale) }));
  }
  const people = facts
    .filter((fact) => fact !== null)
    .reduce((first, second) => (first ? fill(t, "DealPageListJoin", { first, second }) : second), "");

  return (
    <header data-testid="deal-header">
      {backHref && (
        <Link
          href={backHref}
          className="mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-md text-[0.9375rem] font-semibold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)"
        >
          <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
          {t("BackToDeals")}
        </Link>
      )}
      <div className="flex items-center gap-3 @min-[640px]:gap-5">
        <div className="w-16 shrink-0 @min-[640px]:w-[104px]">
          <CarShape shape={carShapeFor(profile)} tone="sold" />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-balance break-words text-[1.1875rem] font-extrabold leading-[1.35] @min-[640px]:text-[1.625rem]">
            <bdi>{car || t("UnknownVehicle")}</bdi>
          </h1>
          <p className="break-words text-sm text-muted-foreground @min-[640px]:mt-0.5 @min-[640px]:text-base">
            {number && people ? fill(t, "DealPageListJoin", { first: people, second: "" }) : people}
            {number && (
              <span className="whitespace-nowrap">
                {t("DealPageNumberWord")} <bdi dir="ltr" data-testid="deal-title-number">{number}</bdi>
              </span>
            )}
          </p>
        </div>
        {menu}
      </div>
    </header>
  );
}
