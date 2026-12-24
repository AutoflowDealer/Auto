"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { planName, type PlanId } from "@/components/settings/plan/planFacts";
import { inText } from "@/components/settings/settingsChange";
import { usePlatformName } from "@/components/social-inbox/AccountsCheck";
import { PLATFORMS, type Platform } from "@/components/social-inbox/conversation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { DisconnectDialog } from "./AccountDialogs";
import { PlatformSection } from "./AccountSection";
import { useSocialServer } from "./useSocialServer";

/**
 * The accounts that were connected before the plan ended. Their messages still make leads and their
 * replies still go out, so each can be disconnected. The server does not answer the status query
 * outside the plan; a stored account name is what is left to know them by.
 */
function StillConnected({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const platformName = usePlatformName();
  const settings = useQuery(api.orgSettings.get, { orgId });
  const server = useSocialServer(orgId);
  const [asking, setAsking] = useState<Platform | null>(null);
  const names = { instagram: settings?.instagramPageName, facebook: settings?.facebookPageName };
  const still = PLATFORMS.filter((platform) => names[platform]);
  return (
    <>
      {still.length > 0 && <p>{t("SetSocPlanStillNote")}</p>}
      {still.map((platform) => (
        <PlatformSection key={platform} title={platformName(platform)} name={names[platform]}>
          <p className="text-muted-foreground">{t("SetSocPlanStill")}</p>
          <button type="button" onClick={() => setAsking(platform)} className={cn(outlineButton, "mt-3")}>
            {t("SetSocOff")}
          </button>
        </PlatformSection>
      ))}
      {asking && (
        <DisconnectDialog
          platform={asking}
          // Nothing is posted outside the plan, but the stored switch goes off and stays off in a new plan.
          stopsPosts={asking === "instagram" && settings?.socialAutoPostEnabled === true}
          server={server}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

export function NotInPlan({ orgId, plan }: Readonly<{ orgId: Id<"organizations">; plan: PlanId }>) {
  const { t } = useLanguage();
  return (
    <>
      <StatusPanel id="social-plan" turn={t("SetSocPlanTurn")} sentence={t("SetSocPlanHead")}>
        <p>{interpolate(t("SetSocPlanNow"), { plan: inText(planName(t, plan)) })}</p>
        <Link href={`/${orgId}/settings/billing`} className={cn(mainButton, "mt-5")}>
          {t("SetSocPlanSee")}
        </Link>
      </StatusPanel>
      <LoadBoundary failed={t("SetSocPlanNamesFailed")}>
        <StillConnected orgId={orgId} />
      </LoadBoundary>
    </>
  );
}
