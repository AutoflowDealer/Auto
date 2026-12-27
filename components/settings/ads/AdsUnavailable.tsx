import Link from "next/link";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Id } from "@/convex/_generated/dataModel";

export function AdsReadFailure({ label, retry }: Readonly<{ label: string; retry: () => void }>) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 p-6">
      <p className="font-bold">{label}</p>
      <button type="button" className={outlineButton} onClick={retry}>{t("WorkRetry")}</button>
    </div>
  );
}

/** There is no setup action for a dealership outside the pilot. */
export function AdsUnavailable({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  return (
    <StatusPanel id="ads-unavailable" sentence={t("SetAdsNotAvailable")}>
      <Link className={outlineButton} href={`/${orgId}/dashboard`}>{t("GoToDashboard")}</Link>
    </StatusPanel>
  );
}
