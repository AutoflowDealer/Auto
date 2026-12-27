"use client";
import Link from "next/link";
import { CalmLine, StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { counted } from "@/components/dashboard/showroom/wording";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatLocalized } from "@/lib/dateLocale";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import type { Profile, Room } from "./networkFacts";

/** Whether requests arrive, and until when. */
export function NetworkNow({ orgId, room }: Readonly<{ orgId: string; room: Room }>) {
  const { t, locale } = useLanguage();
  const day = (at: number) => formatLocalized(at, "d MMM yyyy", locale);
  if (room.kind === "free") return <CalmLine>{counted({ t, locale }, "NetworkFree", room.daysLeft)}</CalmLine>;
  if (room.kind === "featured") return <CalmLine>{t("NetworkFeatured")}</CalmLine>;
  if (room.kind === "package")
    return (
      <CalmLine>
        <span>
          {interpolate(t("NetworkPackage"), { used: room.used, quota: room.quota })}
          {room.restartsAt !== null && ` ${interpolate(t("NetworkPackageUntil"), { date: day(room.restartsAt) })}`}
        </span>
      </CalmLine>
    );
  if (room.kind === "full")
    return (
      <StatusPanel id="network-now" sentence={t("NetworkFullTitle")} values={{ quota: room.quota }}>
        <p className="text-pretty">{interpolate(t("NetworkFullNote"), { date: day(room.restartsAt) })}</p>
      </StatusPanel>
    );
  if (room.kind === "noQuota")
    return (
      <StatusPanel id="network-now" sentence={t("NetworkNoQuotaTitle")}>
        <p className="mb-5 text-pretty">{t("NetworkNoQuotaNote")}</p>
        <Link href={`/${orgId}/settings/feedback`} className={mainButton}>
          {t("SiteOwnWrite")}
        </Link>
      </StatusPanel>
    );
  return (
    <StatusPanel id="network-now" sentence={t("NetworkOverTitle")}>
      <p className="mb-5 text-pretty">{t("NetworkOverNote")}</p>
      <Link href={`/${orgId}/settings/billing`} className={cn(outlineButton, "inline-flex")}>
        {t("NetworkPlans")}
      </Link>
    </StatusPanel>
  );
}

/** The stored name, areas and makes, as they stand in the network's list of dealers. */
export function NetworkPreview({ name, profile }: Readonly<{ name: string | undefined; profile: Profile }>) {
  const { t, locale } = useLanguage();
  const between = locale === "ar" ? "، " : ", ";
  const lines = [profile.areas, profile.brandsCarried].filter((names) => names.length > 0);
  if (!name && lines.length === 0) return null;
  return (
    <div className={cn(panel, "px-5 py-[18px] [overflow-wrap:anywhere]")}>
      <p className="text-[0.9375rem] text-muted-foreground">{t("NetworkPreview")}</p>
      {name && (
        <p className="text-[1.1875rem] font-extrabold">
          <bdi>{name}</bdi>
        </p>
      )}
      {lines.map((names, index) => (
        <p key={index}>{names.join(between)}</p>
      ))}
    </div>
  );
}
