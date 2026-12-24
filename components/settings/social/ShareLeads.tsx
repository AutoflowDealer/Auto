"use client";
import Link from "next/link";
import { useMutation, useQuery } from "convex/react";
import { Toggle } from "@/components/notifications/Toggle";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useDirectChange } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { PlatformSection, Switches } from "./AccountSection";

function ShareSwitch({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const settings = useQuery(api.orgSettings.get, { orgId });
  const share = useMutation(api.orgSettings.setGeneratedLeadAutoAssignmentEnabled);
  const { busy, run } = useDirectChange();
  if (settings === undefined) return <div aria-hidden className={cn(skeletonBar, "h-11")} />;
  // The server answers null when it could not check who is asking. That is not "off".
  if (settings === null)
    return (
      <p role="alert" className="font-bold text-(--show-accent-text)">
        {t("SetSocShareFailed")}
      </p>
    );
  return (
    <Toggle
      label={t("SetSocShareAuto")}
      note={t("SetSocShareAutoNote")}
      on={settings.generatedLeadAutoAssignmentEnabled ?? false}
      busy={busy}
      onChange={(enabled) => void run(() => share({ orgId, enabled }), t("SetSocSaved"))}
    />
  );
}

/** Who gets a new lead, wherever it came from: not part of any plan, so it is here with no account too. */
export function ShareLeads({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  return (
    <PlatformSection title={t("SetSocShare")}>
      <LoadBoundary failed={t("SetSocShareFailed")}>
        <Switches>
          <ShareSwitch orgId={orgId} />
        </Switches>
      </LoadBoundary>
      <Link href={`/${orgId}/team`} className={cn(outlineButton, "mt-4 w-fit")}>
        {t("SetSocShareWho")}
      </Link>
    </PlatformSection>
  );
}
