"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { toast } from "sonner";
import { PageHead } from "@/components/page-kit/PageFrame";
import { panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { AskPlanDialog } from "@/components/settings/plan/AskPlanDialog";
import { PlanEmail, PlanList } from "@/components/settings/plan/PlanList";
import { PlanNow } from "@/components/settings/plan/PlanNow";
import { planName, type Plan, type PlanId } from "@/components/settings/plan/planFacts";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";

export default function BillingPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("DoorBilling")} failed={t("BillFailed")}>
      {activeOrgId ? <PlanPage key={activeOrgId} orgId={activeOrgId} /> : <PlanBones />}
    </SettingsFrame>
  );
}

function PlanPage({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const subscription = useQuery(api.subscriptions.getMySubscription, { orgId });
  const usage = useQuery(api.subscriptions.getUsageStats, { orgId });
  const plans = useQuery(api.subscriptions.getPlans, {});
  const showPricing = useQuery(api.subscriptions.getShowPricing, {});
  const [asking, setAsking] = useState<Plan[] | null>(null);
  const [asked, setAsked] = useState<PlanId | null>(null);

  // An answer with nothing in it will not fill itself in: <SettingsFrame> says so and offers another try.
  if (subscription === null || usage === null || plans === null) throw new Error("The plan was read without an answer");
  if (!subscription || !usage || !plans || showPricing === undefined) return <PlanBones />;

  // The line at the top stays, but it can be out of sight from the row that was pressed.
  function passedOn(plan: PlanId) {
    setAsked(plan);
    toast(t("BillPassedOn"));
  }

  return (
    <>
      <PageHead title={t("DoorBilling")} />
      {asked && (
        <p className={cn(panel, "px-[18px] py-4 text-pretty @min-[640px]:px-8")}>
          {interpolate(t("BillAsked"), { plan: planName(t, asked) })} <PlanEmail />
        </p>
      )}
      <PlanNow subscription={subscription} usage={usage} plans={plans} onAsk={setAsking} />
      <PlanList plans={plans} subscription={subscription} showPricing={showPricing} onAsk={setAsking} />
      {asking && (
        <AskPlanDialog orgId={orgId} choices={asking} usage={usage} onAsked={passedOn} onClose={() => setAsking(null)} />
      )}
    </>
  );
}

function PlanBones() {
  const { t } = useLanguage();
  return (
    <>
      <PageHead title={t("DoorBilling")} />
      <p role="status" className="sr-only">
        {t("BillLoading")}
      </p>
      <div aria-hidden className={cn(panel, "space-y-6 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-9 w-4/5")} />
        <div className={cn(skeletonBar, "h-4 w-full")} />
        <div className={cn(skeletonBar, "h-4 w-full")} />
      </div>
      <div aria-hidden className="border-t">
        {[0, 1, 2, 3].map((row) => (
          <div key={row} className="flex min-h-[4.75rem] items-center gap-6 border-b px-1 py-3">
            <div className={cn(skeletonBar, "h-5 w-2/5")} />
            <div className={cn(skeletonBar, "ms-auto h-4 w-24")} />
          </div>
        ))}
      </div>
    </>
  );
}
