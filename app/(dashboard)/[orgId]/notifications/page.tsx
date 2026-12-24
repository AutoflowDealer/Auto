"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { NotificationsFeed } from "@/components/notifications/NotificationsFeed";
import { ReachSettings } from "@/components/notifications/ReachSettings";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";

const quietLink =
  "inline-flex min-h-11 items-center text-muted-foreground underline decoration-(--show-pill) underline-offset-4 hover:text-foreground";

/** What needs this person and what is only news; the ones cleared away; and how they arrive outside. */
export default function NotificationsPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  const view = useSearchParams().get("view");
  if (!activeOrgId) return null;
  const page = `/${activeOrgId}/notifications`;
  if (view === "old" || view === "reach") {
    const old = view === "old";
    return (
      <PageFrame className="space-y-6">
        <div>
          <Link prefetch={false} href={page} className={quietLink}>
            {t("TellTitle")}
          </Link>
          <PageHead title={t(old ? "TellOldTitle" : "TellReach")} note={t(old ? "TellOldNote" : "TellReachNote")} />
        </div>
        <LoadBoundary key={view} failed={t(old ? "TellFailed" : "TellReachFailed")}>
          {old ? <NotificationsFeed orgId={activeOrgId} old /> : <ReachSettings orgId={activeOrgId} />}
        </LoadBoundary>
      </PageFrame>
    );
  }
  return (
    <PageFrame className="space-y-6">
      <PageHead
        title={t("TellTitle")}
        action={
          <Link prefetch={false} href={`${page}?view=reach`} className={outlineButton}>
            {t("TellReach")}
          </Link>
        }
      />
      <LoadBoundary key="new" failed={t("TellFailed")}>
        <NotificationsFeed orgId={activeOrgId} old={false} />
      </LoadBoundary>
      <p>
        <Link prefetch={false} href={`${page}?view=old`} className={quietLink}>
          {t("TellSeeOld")}
        </Link>
      </p>
    </PageFrame>
  );
}
