"use client";

import { useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { toast } from "sonner";
import { DashboardPanel } from "@/components/dashboard/showroom/ReadFailure";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useNow, When } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { AdsLeadPagination } from "./AdsLeadPagination";
import { AdConversations, OpenAdChat } from "./AdConversations";

export function AdFollowUpList({ orgId, canRecord }: Readonly<{ orgId: Id<"organizations">; canRecord: boolean }>) {
  const { t } = useLanguage();
  const now = useNow();
  const [page, setPage] = useState(0);
  const result = useQuery(api.ads.campaignLeadReads.followUpQueue, { orgId, page });

  return (
    <section className={cn(panel, "space-y-2 p-6")}>
      <h2 className="text-lg font-extrabold">{t("AdsFollowUp")}</h2>
      {result === undefined && <p role="status">{t("AdsLeadListLoading")}</p>}
      {result === null && <p className="text-muted-foreground">{t("AdsLeadListUnavailable")}</p>}
      {result && !result.complete && <p role="status" className="text-muted-foreground">{t("AdsFollowUpPartial")}</p>}
      {result?.complete && result.waiting.length === 0 && (
        <p className="text-muted-foreground">{t(result.lastPage > 0 ? "AdsFollowUpPageEmpty" : "AdsFollowUpEmpty")}</p>
      )}
      {Boolean(result?.waiting.length) && (
        <ul className="divide-y">
          {result?.waiting.map(({ leadId, name, waitingSince, attemptedAt, conversation }) => (
            <li key={leadId} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-2">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <Link className="font-semibold underline-offset-4 hover:underline" href={`/${orgId}/leads/${leadId}`}>
                  <bdi>{name ?? t("AdsUnnamedLead")}</bdi>
                </Link>
                <p className="text-sm text-muted-foreground">{t("AdsWaitingSince")} <When at={waitingSince} now={now} /></p>
                {attemptedAt !== null && (
                  <p className="text-sm text-muted-foreground">{t("AdsLastNoAnswer")} <When at={attemptedAt} now={now} /></p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <OpenAdChat orgId={orgId} thread={conversation} />
                {canRecord && <FollowUpActions orgId={orgId} leadId={leadId} />}
              </div>
            </li>
          ))}
        </ul>
      )}
      {result && <AdsLeadPagination page={result.page} lastPage={result.lastPage} onPageChange={setPage} />}
      <DashboardPanel label={t("AdsRecentConversations")}>
        <AdConversations orgId={orgId} />
      </DashboardPanel>
    </section>
  );
}

function FollowUpActions({ orgId, leadId }: Readonly<{ orgId: Id<"organizations">; leadId: Id<"leads"> }>) {
  const { t } = useLanguage();
  const record = useMutation(api.ads.campaignLeadReads.recordFollowUp);
  const [saving, setSaving] = useState(false);

  async function save(outcome: "contacted" | "no_answer") {
    setSaving(true);
    try {
      await record({ orgId, leadId, outcome });
      toast.success(t("AdsContactSaved"));
    } catch {
      toast.error(t("AdsContactSaveFailed"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={outlineButton} disabled={saving} onClick={() => void save("no_answer")}>
        {t("AdsRecordNoAnswer")}
      </button>
      <button type="button" className={outlineButton} disabled={saving} onClick={() => void save("contacted")}>
        {t("AdsRecordContact")}
      </button>
    </div>
  );
}
