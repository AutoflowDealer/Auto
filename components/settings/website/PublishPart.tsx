"use client";
import { useMutation } from "convex/react";
import type { ReactNode } from "react";
import { Check, Minus } from "lucide-react";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Hint, Warning } from "@/components/settings/EditParts";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { OpenLink } from "./Overview";
import { PartFrame } from "./PartFrame";
import { hidesEveryCar, type Part } from "./siteFacts";
import type { SiteEdits } from "./useSite";

type OrgId = Id<"organizations">;

export function PublishPart({ orgId, site, onGo, onPublish }: Readonly<{
  orgId: OrgId;
  site: SiteEdits;
  onGo: (part: Part | null) => void;
  onPublish: () => void;
}>) {
  const { t } = useLanguage();
  const { address, live } = site.standing;
  return (
    <PartFrame
      site={site}
      part="publish"
      note={t("SiteWaits")}
      onGo={onGo}
      last={
        address ? (
          <button type="button" onClick={onPublish} className={mainButton}>
            {t(live ? "SitePublishAgain" : "SitePublish")}
          </button>
        ) : (
          <button type="button" onClick={() => onGo("address")} className={mainButton}>
            {t("SiteChooseAddress")}
          </button>
        )
      }
    >
      <ul className="border-t">
        <Fact done={address !== null}>
          {address ? interpolate(t("SiteReadyAddress"), { address: `\u2068${address}\u2069` }) : t("SiteReadyNoAddress")}
        </Fact>
        <Fact done>{t("SiteReadyCars")}</Fact>
        <Fact done>{t(site.switches.values.price.enabled ? "SitePricesOn" : "SitePricesOff")}</Fact>
        {site.dirty && <Fact done={false}>{t("SiteReadyUnsaved")}</Fact>}
      </ul>
      <NoCars site={site} />
      <div>
        <OpenLink href={`/dealer-site?previewOrgId=${orgId}`}>{t("SitePreview")}</OpenLink>
        <Hint className="mt-1.5">{t("SitePreviewNote")}</Hint>
      </div>
    </PartFrame>
  );
}

function Fact({ done, children }: Readonly<{ done: boolean; children: ReactNode }>) {
  const Mark = done ? Check : Minus;
  return (
    <li className="flex items-start gap-3 border-b px-1 py-3 [overflow-wrap:anywhere]">
      <Mark aria-hidden strokeWidth={3} className={done ? "mt-1 size-[18px] shrink-0 text-(--show-cash)" : "mt-1 size-[18px] shrink-0 text-(--show-amber-text)"} />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** Two pairs of switches leave the site with no car at all. */
function NoCars({ site }: Readonly<{ site: SiteEdits }>) {
  const { t } = useLanguage();
  const none = hidesEveryCar(site.switches.values);
  if (!none.price && !none.photos) return null;
  return <Warning>{t(none.price ? "SiteNoCarsPrice" : "SiteNoCarsPhotos")}</Warning>;
}

export function PublishDialog({ site, onDone, onClose }: Readonly<{ site: SiteEdits; onDone: () => void; onClose: () => void }>) {
  const { t } = useLanguage();
  const { address } = site.standing;
  return (
    <SettingsDialog
      title={t("SitePublishTitle")}
      name={address ?? undefined}
      note={`${t("SiteReadyCars")}. ${t(site.switches.values.price.enabled ? "SitePricesOn" : "SitePricesOff")}.`}
      ok={t("SitePublishOk")}
      onSave={async () => {
        if (!(await site.publish())) return false;
        onDone();
        return t("SitePublished");
      }}
      onClose={onClose}
    >
      {site.dirty && <p className="sm:col-span-full">{t("SiteReadyUnsaved")}.</p>}
      <div className="empty:hidden sm:col-span-full">
        <NoCars site={site} />
      </div>
    </SettingsDialog>
  );
}

export function TakeDownDialog({ orgId, address, onClose }: Readonly<{ orgId: OrgId; address: string | null; onClose: () => void }>) {
  const { t } = useLanguage();
  const unpublish = useMutation(api.websites.unpublish);
  return (
    <SettingsDialog
      title={t("SiteTakeDownTitle")}
      name={address ?? undefined}
      note={t("SiteTakeDownNote")}
      ok={t("SiteTakeDownOk")}
      onSave={async () => {
        await unpublish({ orgId });
        return t("SiteTakenDown");
      }}
      onClose={onClose}
    />
  );
}
