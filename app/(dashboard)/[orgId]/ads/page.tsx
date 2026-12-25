"use client";

import Link from "next/link";
import { useQuery } from "convex/react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { DashboardPanel } from "@/components/dashboard/showroom/ReadFailure";
import { lowerGrid } from "@/components/dashboard/showroom/Frame";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { AccountRow } from "@/components/settings/ads/AccountRow";
import { useConnection } from "@/components/settings/ads/useConnection";
import { useNow } from "@/components/page-kit/When";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PERMISSIONS } from "@/convex/utils/permissions";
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
  const connection = useConnection(orgId);
  const membership = useQuery(api.memberships.getMyMembership, { orgId });
  const settingsHref = `/${orgId}/settings/ads`;

  if (connection === undefined || membership === undefined) {
    return <p role="status">{t("AdsConnectionLoading")}</p>;
  }
  if (connection === "unavailable") {
    return <p className={cn(panel, "p-6")}>{t("SetAdsNotAvailable")}</p>;
  }

  const accounts = connection.accounts.filter((account) => account.reasonCode !== "deselected");
  const owner = membership?.isSystemOwnerRole === true;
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
      {connected && (
        <>
          <div className={lowerGrid}>
            <section className="min-w-0 space-y-2">
              <h2 className="text-lg font-extrabold">{t("AdsSuggestions")}</h2>
              <p className="text-muted-foreground">{t("AdsSuggestionsPending")}</p>
            </section>
            <section data-showroom-cash className="min-w-0 space-y-3 rounded-[22px] bg-(--show-cash) p-6 text-(--show-ink-text)">
              <h2 className="font-bold text-(--show-cash-soft)">{t("AdsSpending")}</h2>
              <p className="text-balance text-2xl font-extrabold">{t("AdsSpendingPending")}</p>
            </section>
          </div>
          <section className="space-y-2 border-t pt-5">
            <h2 className="text-lg font-extrabold">{t("AdsCampaigns")}</h2>
            <p className="text-muted-foreground">{t("AdsCampaignsPending")}</p>
          </section>
        </>
      )}
    </div>
  );
}
