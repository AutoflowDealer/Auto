"use client";
import { PageFrame } from "@/components/page-kit/PageFrame";
import { skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { cn } from "@/lib/utils";
import { SocialDesk } from "./SocialDesk";

/** The social inbox of the dealership that is open. Another dealership starts a new page, so no text crosses over. */
export function SocialQueueView() {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  return (
    <PageFrame className="social-queue">
      {activeOrgId ? (
        <SocialDesk key={activeOrgId} orgId={activeOrgId} />
      ) : (
        <>
          <p role="status" className="sr-only">{t("Loading")}</p>
          <div aria-hidden className="space-y-4 pt-2">
            <div className={cn(skeletonBar, "h-7 w-1/3")} />
            <div className={cn(skeletonBar, "h-11 w-3/5")} />
          </div>
        </>
      )}
    </PageFrame>
  );
}
