"use client";
import Link from "next/link";
import { usePaginatedQuery } from "convex/react";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { ListBones } from "@/components/settings/SettingsList";
import { inText } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { calculateCommissionFromTiers } from "@/lib/commissionRule";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";

type Props = Readonly<{ orgId: Id<"organizations">; currency: string }>;
/** The example's profit, and how many people are asked for at a time (as the Team page does). */
const EXAMPLE_PROFIT = 1000;
const PAGE_SIZE = 100;

/** Everyone earns by their own rate. The rate itself is changed on the Team page. */
export function PeopleRates({ orgId, currency }: Props) {
  const { t } = useLanguage();
  return (
    <>
      <StatusPanel id="commission-people" sentence={t("SetComPersonHero")}>
        <p className="text-muted-foreground">{t("SetComPeopleNote")}</p>
        <Link href={`/${orgId}/team`} className={`${outlineButton} mt-4 w-fit`}>
          {t("SetComOpenTeam")}
        </Link>
      </StatusPanel>
      <section aria-labelledby="commission-rates">
        <SectionHead id="commission-rates" title={t("SetComPeople")} />
        <LoadBoundary key={orgId} failed={t("SetComPeopleFailed")}>
          <People orgId={orgId} currency={currency} />
        </LoadBoundary>
      </section>
    </>
  );
}

function People({ orgId, currency }: Props) {
  const { t, locale } = useLanguage();
  const { results, status, loadMore } = usePaginatedQuery(api.memberships.list, { orgId }, { initialNumItems: PAGE_SIZE });
  if (status === "LoadingFirstPage") return <ListBones />;
  const money = (amount: number) => inText(formatMoneyDisplay(amount, currency, locale));
  return (
    <>
      <ul className="border-t">
        {results.map(({ _id, userName, commissionRate }) => {
          const share = calculateCommissionFromTiers(EXAMPLE_PROFIT, [{ minProfitAmount: 0, commissionPct: commissionRate }]);
          return (
            <li key={_id} className="flex min-h-16 items-center justify-between gap-5 border-b px-1 py-3">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="text-[1.0625rem] font-bold leading-normal">
                  <bdi>{userName}</bdi>
                </p>
                <p className="text-[0.9375rem] text-muted-foreground">
                  {commissionRate > 0
                    ? interpolate(t("SetComPersonExample"), { profit: money(EXAMPLE_PROFIT), share: money(share) })
                    : t("SetComPersonNone")}
                </p>
              </div>
              {commissionRate > 0 && <bdi className="shrink-0 text-xl font-extrabold">{commissionRate}%</bdi>}
            </li>
          );
        })}
      </ul>
      {(status === "CanLoadMore" || status === "LoadingMore") && (
        <button
          type="button"
          disabled={status === "LoadingMore"}
          onClick={() => loadMore(PAGE_SIZE)}
          className={`${outlineButton} mt-4 disabled:opacity-70`}
        >
          {t("SetComMore")}
        </button>
      )}
    </>
  );
}
