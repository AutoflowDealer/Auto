"use client";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PAGE_TITLE_ID, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { EmptyList } from "@/components/settings/SettingsList";
import { useDirectChange } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { AddressDialog, AddressPart } from "./AddressPart";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { DomainOnly, RemoveAfterDowngrade } from "./OwnedAddress";
import { LookPart } from "./LookPart";
import { Overview } from "./Overview";
import { PublishDialog, PublishPart, TakeDownDialog } from "./PublishPart";
import { RequestsPart } from "./RequestsPart";
import { ShowPart } from "./ShowPart";
import type { Part, Site } from "./siteFacts";
import { useSite } from "./useSite";

type OrgId = Id<"organizations">;

/**
 * The plan first: the site's own read is refused when the plan does not include a website, and a
 * refusal looks like any other failure. The plan's answer names the feature, so nothing is guessed.
 */
export function SiteView({ orgId }: Readonly<{ orgId: OrgId }>) {
  const subscription = useQuery(api.subscriptions.getMySubscription, { orgId });
  const included = subscription?.planDetails.gates.websiteBuilder;
  const { hasPermission, isLoading, isOwner } = usePermissions();
  const domainOnly = !isOwner && hasPermission(PERMISSIONS.WEBSITE_DOMAIN_MANAGE) && !hasPermission(PERMISSIONS.WEBSITE_VIEW);
  const status = useQuery(api.websites.getStatus, included && !isLoading && !domainOnly ? { orgId } : "skip");
  // An answer with nothing in it will not fill itself in: <SettingsFrame> says so and offers another try.
  if (subscription === null) throw new Error("The plan was read without an answer");
  if (included === false) return <NotInPlan orgId={orgId} />;
  if (included && domainOnly) return <DomainOnly orgId={orgId} />;
  if (status === undefined) return <SiteBones />;
  const { settings } = status;
  return settings ? <MadeSite orgId={orgId} site={{ ...status, settings }} /> : <NoSite orgId={orgId} />;
}

function MadeSite({ orgId, site: stored }: Readonly<{ orgId: OrgId; site: Site }>) {
  const site = useSite(orgId, stored);
  const [part, setPart] = useState<Part | null>(null);
  const [asking, setAsking] = useState<"address" | "publish" | "down" | null>(null);
  const moved = useRef(false);
  // A part replaces the whole page under its title, so the keyboard starts again from there.
  useEffect(() => {
    if (moved.current) document.getElementById(PAGE_TITLE_ID)?.focus();
  }, [part]);
  function go(to: Part | null) {
    moved.current = true;
    setPart(to);
  }
  const close = () => setAsking(null);
  const publish = () => setAsking("publish");
  return (
    <>
      {part === null && <Overview orgId={orgId} site={site} onGo={go} onPublish={publish} onTakeDown={() => setAsking("down")} />}
      {part === "address" && <AddressPart orgId={orgId} site={site} onGo={go} onChange={() => setAsking("address")} />}
      {part === "show" && <ShowPart site={site} onGo={go} />}
      {part === "look" && <LookPart orgId={orgId} site={site} onGo={go} />}
      {part === "requests" && <RequestsPart orgId={orgId} site={site} onGo={go} />}
      {part === "publish" && <PublishPart orgId={orgId} site={site} onGo={go} onPublish={publish} />}
      {asking === "address" && <AddressDialog orgId={orgId} standing={site.standing} onClose={close} />}
      {asking === "publish" && <PublishDialog site={site} onDone={() => go(null)} onClose={close} />}
      {asking === "down" && <TakeDownDialog orgId={orgId} address={site.standing.openAt} onClose={close} />}
    </>
  );
}

function NotInPlan({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t } = useLanguage();
  return (
    <>
      <PageHead title={t("DoorWebsite")} />
      <RemoveAfterDowngrade orgId={orgId} />
      <EmptyList title={t("SitePlanTitle")} note={t("SitePlanNote")}>
        <Link href={`/${orgId}/settings/billing`} className={mainButton}>
          {t("SitePlans")}
        </Link>
      </EmptyList>
      <div className="space-y-3">
        <p>{t("SitePlanNetwork")}</p>
        <Link href={`/${orgId}/settings/marketplace`} className={cn(outlineButton, "inline-flex")}>
          {t("SiteOpenNetwork")}
        </Link>
      </div>
    </>
  );
}

function NoSite({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t } = useLanguage();
  const start = useMutation(api.websites.startSetup);
  const { busy, run } = useDirectChange();
  return (
    <>
      <PageHead title={t("DoorWebsite")} />
      <EmptyList title={t("SiteEmptyTitle")} note={t("SiteEmptyNote")}>
        <button
          type="button"
          aria-disabled={busy}
          onClick={() => run(() => start({ orgId }), t("SiteMade"))}
          className={cn(mainButton, "aria-disabled:opacity-70")}
        >
          {t(busy ? "WorkSaving" : "SiteMake")}
        </button>
      </EmptyList>
    </>
  );
}

export function SiteBones() {
  const { t } = useLanguage();
  return (
    <>
      <PageHead title={t("DoorWebsite")} />
      <p role="status" className="sr-only">
        {t("SiteLoading")}
      </p>
      <div aria-hidden className={cn(panel, "space-y-6 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-9 w-3/5")} />
        <div className={cn(skeletonBar, "h-4 w-full")} />
        <div className={cn(skeletonBar, "h-11 w-40")} />
      </div>
      <div aria-hidden className="border-t">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex min-h-16 items-center gap-6 border-b px-1 py-3">
            <div className={cn(skeletonBar, "h-5 w-2/5")} />
          </div>
        ))}
      </div>
    </>
  );
}
