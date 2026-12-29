"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { ChevronDown } from "lucide-react";
import { MetaDetails } from "@/components/ads/MetaDetails";
import { AdFollowUpList } from "@/components/ads/AdFollowUpList";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { DashboardPanel } from "@/components/dashboard/showroom/ReadFailure";
import { lowerGrid } from "@/components/dashboard/showroom/Frame";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { AccountRow } from "@/components/settings/ads/AccountRow";
import { AdsReadFailure, AdsUnavailable } from "@/components/settings/ads/AdsUnavailable";
import { useConnection } from "@/components/settings/ads/useConnection";
import { useNow } from "@/components/page-kit/When";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { fromMinorUnits, supportedCurrencyScale } from "@/convex/utils/money";
import { formatInCurrency } from "@/lib/currencyFormat";
import { adDetails } from "@/lib/i18n/domains/adDetails";
import { cn } from "@/lib/utils";

export default function AdsPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();

  return (
    <RoleGuard permissions={[PERMISSIONS.VIEW_ADS_PERFORMANCE]}>
      <PageFrame className="space-y-7">
        <PageHead title={t("AdsPage")} />
        {activeOrgId && (
          <DashboardPanel key={activeOrgId} label={t("AdsConnectionFailed")}>
            <AdsConnection orgId={activeOrgId} />
          </DashboardPanel>
        )}
      </PageFrame>
    </RoleGuard>
  );
}

function AdsConnection({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const now = useNow();
  const { connection, retry } = useConnection(orgId);
  const membership = useQuery(api.memberships.getMyMembership, { orgId });
  const settingsHref = `/${orgId}/settings/ads`;

  if (retry) return <AdsReadFailure label={t("AdsConnectionFailed")} retry={retry} />;
  if (connection === undefined || membership === undefined) {
    return <p role="status">{t("AdsConnectionLoading")}</p>;
  }
  if (connection === "unavailable") {
    return <AdsUnavailable orgId={orgId} />;
  }

  const accounts = connection.accounts.filter((account) => account.reasonCode !== "deselected");
  const owner = membership?.isSystemOwnerRole === true;
  const canReadLeads = owner || membership?.permissions?.includes(PERMISSIONS.VIEW_LEADS) === true;
  const canRecordFollowUp = owner || membership?.permissions?.includes(PERMISSIONS.EDIT_LEADS) === true;
  const connected = connection.status === "healthy" && accounts.length > 0;
  const connectionTitle = {
    disconnected: "SetAdsOffTitle",
    healthy: connected ? "AdsConnectionReady" : "SetAdsPickFirst",
    lost: "SetAdsDead",
    failed: "SetAdsTokenUnchecked",
  } as const;

  return (
    <div className="space-y-7">
      <section className={cn(panel, "space-y-4 p-6 @min-[640px]:p-8")}>
        <h2 className="text-balance text-xl font-extrabold">{t(connectionTitle[connection.status])}</h2>
        {owner && (
          <Link href={settingsHref} className={connected ? outlineButton : mainButton}>
            {t("AdsSettingsLink")}
          </Link>
        )}
        {accounts.length > 0 && (
          <ul className="border-t" aria-label={t("SetAdsAccounts")}>
            {accounts.map((account) => (
              <AccountRow key={account.accountId} account={account} all={accounts} connection={connection.status} now={now} />
            ))}
          </ul>
        )}
      </section>
      {connected && canReadLeads && (
        <DashboardPanel label={t("AdsFollowUp")}>
          <AdFollowUpList orgId={orgId} canRecord={canRecordFollowUp} />
        </DashboardPanel>
      )}
      {connection.status !== "disconnected" && accounts.length > 0 && (
        <DashboardPanel label={t("AdsFiguresFailed")}>
          <AdsFigures orgId={orgId} connected={connected} canReadLeads={canReadLeads} />
        </DashboardPanel>
      )}
    </div>
  );
}

function Metric({ label, value, note }: Readonly<{ label: string; value: string | number; note?: string }>) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd><bdi>{value}</bdi></dd>
      {note && <dd className="basis-full pb-2 text-xs text-muted-foreground">{note}</dd>}
    </div>
  );
}

function suggestionStatus(published: number, failed: boolean, aiOff: boolean) {
  if (failed) return "AdsSuggestionsUnavailable";
  if (!published) return "AdsSuggestionsPending";
  return aiOff ? "AdsSuggestionsOff" : "AdsSuggestionsEmpty";
}

function reviewCampaign(id: string) {
  const details = document.getElementById("ads-campaign-" + id);
  if (!(details instanceof HTMLDetailsElement)) return;
  details.open = true;
  details.querySelector("summary")?.focus();
  details.scrollIntoView?.({ block: "center" });
}

const suggestionLabels = {
  qualifiedCost: ["AdsCostPerQualified", "AdsQualifiedLeads"],
  qualification: ["AdsQualificationRate", "AdsTrackedLeads"],
  expensive: ["AdsCostPerConversation", "AdsConversationStarts"],
  efficient: ["AdsCostPerConversation", "AdsConversationStarts"],
} as const;

function AdsFigures({ orgId, connected, canReadLeads }: Readonly<{
  orgId: Id<"organizations">;
  connected: boolean;
  canReadLeads: boolean;
}>) {
  const { isRtl, t } = useLanguage();
  const result = useQuery(api.ads.metaSpend.dashboardSpend, { orgId });
  const accounts = Array.isArray(result) ? result : [];
  const published = accounts.flatMap((account) => account.report ? [{ ...account, report: account.report }] : []);
  const failed = accounts.some((account) => account.syncFailed);
  const words = isRtl ? adDetails.ar : adDetails.en;
  const suggestions = published.flatMap(account => {
    const { name, currency, report, advice, syncFailed } = account;
    if (!connected || syncFailed || !Array.isArray(advice)) return [];
    const calls = "callAdvice" in account ? account.callAdvice : undefined;
    const phone: typeof advice = Array.isArray(calls) ? calls : [];
    return [...advice, ...phone].flatMap(item => {
      const campaign = report.campaigns?.find(row => row.id === item.campaignId);
      return campaign ? [{ item, campaign, currency, accountName: name, phone: phone.includes(item) }] : [];
    });
  });
  const aiOff = published.some(account => account.advice === null);

  if (!connected && published.length === 0) return null;

  const dash = t("AdsNoQualifiedLeadCost");
  const percent = new Intl.NumberFormat(isRtl ? "ar" : "en-US", { style: "percent", maximumFractionDigits: 1 });
  const displayed = (minor: number, currency: string) =>
    formatInCurrency(isRtl ? "ar" : "en-US", currency, fromMinorUnits(minor, currency), supportedCurrencyScale(currency) ?? 2);

  const cost = (minor: number | null | undefined, currency: string) =>
    minor == null ? dash : displayed(minor, currency);

  return (
    <>
      <div className={lowerGrid}>
        <section className="min-w-0 space-y-2">
          <h2 className="text-lg font-extrabold">{t("AdsSuggestions")}</h2>
          {suggestions.length === 0 ? (
            <p className="text-muted-foreground">{t(suggestionStatus(published.length, failed, aiOff))}</p>
          ) : (
            <ul className="divide-y">
              {suggestions.map(({ item, campaign, currency, accountName, phone }) => {
                const [metric, sample] = suggestionLabels[item.kind];
                const amount = (value: number) => item.kind === "qualification"
                  ? percent.format(value / 1000) : displayed(value, currency);
                const explanation = isRtl ? item.copy?.ar : item.copy?.en;
                return (
                  <li key={campaign.id} className="space-y-2 py-3 text-sm">
                    <h3 className="font-semibold [overflow-wrap:anywhere]">
                      {accounts.length > 1 && <><bdi>{accountName}</bdi> · </>}
                      <bdi>{campaign.name}</bdi>
                    </h3>
                    <p className="flex flex-wrap gap-x-3 gap-y-1">
                      <span>{phone ? words.callCost : t(metric)} <bdi className="font-bold">{amount(item.value)}</bdi></span>
                      <span>{phone ? words.callBenchmark : t("AdsPaidAverage")} <bdi>{amount(item.average)}</bdi></span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {phone ? words.click_to_call_native_60s_call_connect : t(sample)} <bdi>{item.count}</bdi> · <bdi>{item.since} – {item.until}</bdi>
                    </p>
                    {explanation && <p><span className="text-muted-foreground">{t("AdsAiExplanation")} · </span>{explanation}</p>}
                    <button type="button" className={outlineButton} aria-controls={"ads-campaign-" + campaign.id}
                      aria-label={t("AdsReviewCampaign") + " " + campaign.name} onClick={() => reviewCampaign(campaign.id)}>
                      {t("AdsReviewCampaign")}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section data-showroom-cash className="min-w-0 space-y-3 rounded-[22px] bg-(--show-cash) p-6 text-(--show-ink-text)">
          <h2 className="font-bold text-(--show-cash-soft)">{t("AdsSpending")}</h2>
          {published.length === 0 && <p className="text-balance text-2xl font-extrabold">{t("AdsSpendingPending")}</p>}
          {published.map(({ accountId, name, currency, report }) => (
            <div key={accountId}>
              {accounts.length > 1 && <p className="break-words"><bdi>{name}</bdi></p>}
              <p className="text-2xl font-extrabold"><bdi>{displayed(report.totalMinor, currency)}</bdi></p>
              <p className="text-sm"><bdi>{report.since} – {report.until}</bdi></p>
            </div>
          ))}
          {failed && <p role="status">{t("AdsFiguresFailed")}</p>}
        </section>
      </div>
      <section className="space-y-2 border-t pt-5">
        <h2 className="text-lg font-extrabold">{t("AdsCampaigns")}</h2>
        {published.length === 0 && <p className="text-muted-foreground">{t("AdsCampaignsPending")}</p>}
        {published.map(({ accountId, name, currency, report, syncFailed }) => (
          <div key={accountId} className="space-y-2">
            {accounts.length > 1 && <h3 className="break-words font-semibold"><bdi>{name}</bdi></h3>}
            {!report.campaigns?.length ? <p className="text-muted-foreground">{t("AdsCampaignsEmpty")}</p> : (
              <ul className="divide-y">
                {report.campaigns.map(({ ads, id, name, spendMinor, conversations, costPerConversationMinor, attribution }) => (
                  <li key={id} className="min-w-0">
                    <details id={"ads-campaign-" + id} className="group/campaign">
                      <summary className="block cursor-pointer list-none space-y-1 rounded-sm py-2 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) [&::-webkit-details-marker]:hidden">
                        <span className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-1">
                          <span className="flex min-w-0 items-start gap-2">
                            <ChevronDown aria-hidden className="mt-1 size-4 shrink-0 text-muted-foreground group-open/campaign:rotate-180" />
                            <bdi className="min-w-0 [overflow-wrap:anywhere]">{name}</bdi>
                          </span>
                          <bdi className="shrink-0">{displayed(spendMinor, currency)}</bdi>
                        </span>
                        <span className="flex flex-wrap gap-x-4 ps-6 text-sm text-muted-foreground">
                          {conversations === 0 ? <span>{t("AdsNoConversations")}</span> : (
                            <span>{t("AdsCostPerConversation")} <bdi>{cost(costPerConversationMinor, currency)}</bdi></span>
                          )}
                          {attribution ? (
                            <>
                              <span>{t("AdsQualifiedLeads")} <bdi>{attribution.qualified}</bdi></span>
                              <span>{t("AdsCostPerQualified")} <bdi>{cost(attribution.costPerQualifiedMinor, currency)}</bdi></span>
                            </>
                          ) : t("AdsLeadTrackingPending")}
                        </span>
                      </summary>
                      <dl className="space-y-1 pb-3 ps-6 text-sm">
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted-foreground">{t("AdsSpendPeriod")}</dt>
                          <dd><bdi>{report.since} – {report.until}</bdi></dd>
                        </div>
                        <Metric label={t("AdsConversationStarts")} value={conversations ?? t("AdsMetricUnavailable")}
                          note={conversations == null ? undefined : t("AdsConversationNote")} />
                        {attribution && <Metric label={t("AdsLeadTrackingPeriod")} value={attribution.since + " – " + report.until} />}
                        <Metric label={t("AdsTrackedLeads")} value={attribution?.leads ?? dash} />
                        <Metric label={t("AdsQualificationRate")} value={attribution?.qualificationRate == null ?
                          dash : percent.format(attribution.qualificationRate / 100)} />
                        <Metric label={t("AdsLinkedSales")} value={attribution?.sales ?? (attribution ? t("AdsMetricUnavailable") : dash)} />
                        <Metric label={t("AdsCostPerSale")} value={cost(attribution?.costPerSaleMinor, currency)} />
                      </dl>
                      <MetaDetails ads={connected && !syncFailed ? ads : undefined} currency={currency} fetchedAt={report.fetchedAt}
                        money={minor => displayed(minor, currency)}
                        suggestion={suggestions.find(s => s.item.campaignId === id)} />
                      {connected && canReadLeads && (
                        <div className="pb-3 ps-6">
                          <Link href={`/${orgId}/ads/campaigns/${id}/leads`} className={outlineButton}>
                            {t("AdsViewCampaignLeads")}
                          </Link>
                        </div>
                      )}
                    </details>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
