"use client";

import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useQuery } from "convex/react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { DashboardPanel } from "@/components/dashboard/showroom/ReadFailure";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { cn } from "@/lib/utils";

export default function CampaignLeadsPage() {
  const { campaignId } = useParams<{ campaignId: Id<"adCampaigns"> }>();
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();

  return (
    <RoleGuard permissions={[PERMISSIONS.VIEW_ADS_PERFORMANCE, PERMISSIONS.VIEW_LEADS]}>
      <PageFrame className="space-y-7">
        <PageHead title={t("AdsCampaignLeads")} />
        {activeOrgId && (
          <>
            <Link className={outlineButton} href={`/${activeOrgId}/ads`}>{t("AdsPage")}</Link>
            <DashboardPanel label={t("AdsCampaignLeads")}>
              <CampaignLeads key={`${activeOrgId}:${campaignId}`} orgId={activeOrgId} campaignId={campaignId} />
            </DashboardPanel>
          </>
        )}
      </PageFrame>
    </RoleGuard>
  );
}

function CampaignLeads({ orgId, campaignId }: Readonly<{
  orgId: Id<"organizations">;
  campaignId: Id<"adCampaigns">;
}>) {
  const { t } = useLanguage();
  const [page, setPage] = useState(0);
  const result = useQuery(api.ads.campaignLeadReads.listCampaignLeads, { orgId, campaignId, page });

  if (result === undefined) return <p role="status">{t("AdsLeadListLoading")}</p>;
  if (result === null) return <p className="text-muted-foreground">{t("AdsLeadListUnavailable")}</p>;

  return (
    <section className={cn(panel, "min-w-0 space-y-3 p-6")}>
      <h2 className="text-lg font-extrabold [overflow-wrap:anywhere]"><bdi>{result.name}</bdi></h2>
      <p className="text-sm text-muted-foreground">
        {t("AdsLeadTrackingPeriod")} <bdi>{result.since} – {result.until}</bdi>
      </p>
      {result.leads.length === 0 ? (
        <p className="text-muted-foreground">{t("AdsCampaignLeadsEmpty")}</p>
      ) : (
        <>
          <p>{t("AdsTrackedLeads")} <bdi>{result.count}</bdi></p>
          <ul className="divide-y">
            {result.leads.map(({ leadId, name }) => (
              <li key={leadId} className="min-w-0 py-2 [overflow-wrap:anywhere]">
                <Link href={`/${orgId}/leads/${leadId}`} className="font-semibold underline-offset-4 hover:underline">
                  <bdi>{name ?? t("AdsUnnamedLead")}</bdi>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {result.lastPage > 0 && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={outlineButton} disabled={result.page === 0} onClick={() => setPage(result.page - 1)}>
            {t("AdsPreviousPage")}
          </button>
          <button type="button" className={outlineButton} disabled={result.page >= result.lastPage} onClick={() => setPage(result.page + 1)}>
            {t("AdsNextPage")}
          </button>
        </div>
      )}
    </section>
  );
}
