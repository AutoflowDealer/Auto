"use client";
import { useQuery } from "convex/react";
import { counted } from "@/components/dashboard/showroom/wording";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { panel, skeletonBar } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { REVERSALS_AT_ONCE, REVERSALS_LOOKED_AT } from "./entry";

/** How many entries wait, and whose turn it is. It says what was found, never that nothing waits. */
export function Waiting({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const me = useQuery(api.users.getMe);
  const drafts = useQuery(api.financialAudit.listPendingManualJournals, { orgId });
  const reversals = useQuery(api.manualJournalReversal.listPendingManualJournalReversals, { orgId });
  if (drafts === undefined || reversals === undefined) {
    return (
      <div role="status" className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <span className="sr-only">{t("ManReading")}</span>
        <div aria-hidden className={cn(skeletonBar, "h-4 w-28")} />
        <div aria-hidden className={cn(skeletonBar, "h-8 w-4/5")} />
      </div>
    );
  }
  const all = drafts.length + reversals.length;
  // The server looks at the newest requests only and does not say when it left some out.
  const older = <p className="text-[0.9375rem] text-muted-foreground">{interpolate(t("ManOlder"), { n: REVERSALS_LOOKED_AT })}</p>;
  if (all === 0) {
    return <StatusPanel id="manual-entries-waiting" sentence={t("ManFoundNone")}>{older}</StatusPanel>;
  }

  const yours = me
    ? drafts.filter(({ createdBy }) => createdBy !== me._id).length
      + reversals.filter(({ requestedBy }) => requestedBy !== me._id).length
    : 0;
  let who: "Yours" | "Others" | "Someones" = "Someones";
  if (me) who = yours > 0 ? "Yours" : "Others";
  // A list cut by the server has more behind it, and nobody knows whose they are.
  const sentence = reversals.length >= REVERSALS_AT_ONCE
    ? interpolate(t("ManAtLeast"), { n: all })
    : counted({ t, locale }, yours > 0 ? "ManYours" : "ManWaiting", yours || all);
  return (
    <StatusPanel
      id="manual-entries-waiting"
      turn={t({ Yours: "ManYourTurn", Others: "ManOthersTurn", Someones: "ManSomeonesTurn" }[who])}
      sentence={sentence}
    >
      <p>{t(`Man${who}Note`)}</p>
      {older}
    </StatusPanel>
  );
}
