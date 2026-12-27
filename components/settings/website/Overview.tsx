"use client";
import { useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageHead } from "@/components/page-kit/PageFrame";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ClashNotices, Warning } from "@/components/settings/EditParts";
import { inText, useRefusalWords } from "@/components/settings/settingsChange";
import { toast } from "@/components/ui/sonner";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { formatLocalized } from "@/lib/dateLocale";
import { interpolate } from "@/lib/i18n/interpolate";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { designKey, PART_KEY, PARTS, switchLabel, type Part, type SwitchName } from "./siteFacts";
import type { SiteEdits } from "./useSite";
import { canManageAddress } from "./OwnedAddress";
import { Visitors } from "./Visitors";

type Props = Readonly<{
  orgId: Id<"organizations">;
  site: SiteEdits;
  onGo: (part: Part) => void;
  onPublish: () => void;
  onTakeDown: () => void;
}>;

/** What stands now, the five parts, and what is rarely needed. */
export function Overview({ orgId, site, onGo, onPublish, onTakeDown }: Props) {
  const { t, locale } = useLanguage();
  const { standing } = site;
  const { hasPermission } = usePermissions();
  const mayReadVisitors = hasPermission(PERMISSIONS.WEBSITE_ANALYTICS_VIEW);
  const canConnect = canManageAddress(site, hasPermission(PERMISSIONS.WEBSITE_DOMAIN_MANAGE));
  const published = site.site.settings.publishedAt;
  const publishedOn = published === undefined ? "" : formatLocalized(published, "d MMM yyyy", locale);
  return (
    <>
      <PageHead
        title={t("DoorWebsite")}
        note={standing.address && <bdi className="[overflow-wrap:anywhere]">{standing.address}</bdi>}
        action={standing.openAt && <OpenLink href={`https://${standing.openAt}`}>{t("SiteOpen")}</OpenLink>}
      />
      <ClashNotices clashes={site.clashes} />
      {site.dirty && <Unsaved site={site} />}
      <StatusPanel id="site-now" sentence={t(standing.live ? "SiteLive" : standing.down ? "SiteDown" : "SiteDraft")}>
        <div className="space-y-3 text-pretty">
          {standing.live ? (
            <>
              <p>{interpolate(t("SiteCopy"), { date: publishedOn })}</p>
              {standing.savedSince && <p>{t("SiteSavedSince")}</p>}
              {standing.waiting && (
                <Warning>{interpolate(t("SiteOldAddress"), { next: inText(standing.address ?? ""), now: inText(standing.openAt ?? "") })}</Warning>
              )}
            </>
          ) : (
            <p>{t(standing.publicationUnavailable ? "SiteUnavailableNote" : standing.down ? "SiteDownNote" : "SiteDraftNote")}</p>
          )}
        </div>
        <button type="button" onClick={standing.live ? onPublish : () => onGo("publish")} className={cn(mainButton, "mt-5")}>
          {t(standing.live ? "SitePublishAgain" : "SiteGoPublish")}
        </button>
      </StatusPanel>
      {standing.live && mayReadVisitors && (
        <LoadBoundary failed={t("SiteVisitorsFailed")}>
          <Visitors orgId={orgId} />
        </LoadBoundary>
      )}
      <PartRows site={site} publishedOn={publishedOn} onGo={onGo} />
      <ClosedRows>
        <ClosedRow title={t("SiteOwnTitle")} summary={t("SiteOwnLike")}>
          <p className="text-pretty">{canConnect ? t("SiteOwnIntro") : t("SiteOwnNote")}</p>
          {canConnect ? (
            <button type="button" className={outlineButton} onClick={() => onGo("address")}>{t("SiteOwnManage")}</button>
          ) : (
            <Link href={`/${orgId}/settings/feedback`} className={cn(outlineButton, "inline-flex")}>
              {t("SiteOwnWrite")}
            </Link>
          )}
        </ClosedRow>
        {(standing.live || standing.publicationUnavailable) && (
          <ClosedRow title={t("SiteTakeDown")} summary={interpolate(t("SiteTakeDownSince"), { date: publishedOn })}>
            <p className="text-pretty">{t("SiteTakeDownNote")}</p>
            <button type="button" onClick={onTakeDown} className={cn(outlineButton, "text-(--show-accent-text)")}>
              {t("SiteTakeDown")}
            </button>
          </ClosedRow>
        )}
      </ClosedRows>
    </>
  );
}

/** A link that says it opens somewhere else. */
export function OpenLink({ href, children }: Readonly<{ href: string; children: ReactNode }>) {
  const { t } = useLanguage();
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cn(outlineButton, "inline-flex")}>
      {children}
      <span className="sr-only"> {t("SiteNewTab")}</span>
    </a>
  );
}

function PartRows({ site, publishedOn, onGo }: Readonly<{ site: SiteEdits; publishedOn: string; onGo: (part: Part) => void }>) {
  const { t, locale } = useLanguage();
  const { standing } = site;
  const { templateId, languages } = site.look.values;
  const shown = (["price", "photos", "sold"] as const satisfies readonly SwitchName[]).filter((name) => site.switches.values[name].enabled);
  const summary: Record<Part, ReactNode> = {
    address: standing.address ? <bdi>{standing.address}</bdi> : t("SiteNoAddress"),
    show: shown.map((name) => t(switchLabel(name))).join(locale === "ar" ? "، " : ", "),
    look: `${t(languages.defaultLanguage === "ar" ? "SiteArabic" : "SiteEnglish")}${locale === "ar" ? "، " : ", "}${t(designKey(templateId))}`,
    requests: t("SiteRequestsNote"),
    publish: publishedOn && interpolate(t("SiteTakeDownSince"), { date: publishedOn }),
  };
  return (
    <ul className="border-t">
      {PARTS.map((part) => (
        <li key={part} className="border-b">
          <button
            type="button"
            onClick={() => onGo(part)}
            className="flex min-h-16 w-full items-center gap-3 rounded-lg px-1 py-3 text-start [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-[1.0625rem] font-bold leading-normal">{t(PART_KEY[part])}</span>{" "}
              {summary[part] && <span className="block text-[0.9375rem] text-muted-foreground">{summary[part]}</span>}
            </span>
            <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground rtl:rotate-180" />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Changes from the parts that were left without saving. */
function Unsaved({ site }: Readonly<{ site: SiteEdits }>) {
  const { t } = useLanguage();
  const [refused, setRefused] = useState<string | null>(null);
  const words = useRefusalWords();
  async function save() {
    setRefused(null);
    try {
      if (await site.save()) toast.success(t("SiteSaved"));
    } catch (error) {
      setRefused(site.why(error) || words(error));
    }
  }
  return (
    <div className={cn(panel, "px-[18px] py-4 @min-[640px]:px-8")}>
      <p className="font-bold">{t("SiteUnsaved")}</p>
      {refused && (
        <p role="alert" className="mt-1 font-bold text-(--show-accent-text)">
          {refused}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2.5">
        <button type="button" aria-disabled={site.saving} onClick={save} className={cn(outlineButton, "aria-disabled:opacity-70")}>
          {t(site.saving ? "WorkSaving" : "SiteSave")}
        </button>
        <button type="button" aria-disabled={site.saving} onClick={() => !site.saving && site.drop()} className={outlineButton}>
          {t("SiteDrop")}
        </button>
      </div>
    </div>
  );
}
