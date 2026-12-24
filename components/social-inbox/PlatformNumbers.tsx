"use client";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { usePlatformName } from "./AccountsCheck";
import { PLATFORMS } from "./conversation";

function Numbers({ orgId }: { orgId: Id<"organizations"> }) {
  const { t } = useLanguage();
  const platformName = usePlatformName();
  const stats = useQuery(api.socialInbox.platformStats, { orgId });
  if (!stats) return <div aria-hidden className={cn(skeletonBar, "h-5 w-2/3")} />;
  return (
    <div className="grid gap-3 @min-[640px]:grid-cols-2">
      {PLATFORMS.map((platform) => {
        const { uniqueContacts, dms, comments } = stats[platform];
        return (
          <section key={platform} className={cn(panel, "px-[18px] py-4")}>
            <h3 className="font-extrabold">{platformName(platform)}</h3>
            <dl className="mt-1">
              {([["SocNumbersPeople", uniqueContacts], ["SocNumbersMessages", dms], ["SocNumbersComments", comments]] as const).map(
                ([label, count]) => (
                  <div key={label} className="flex justify-between gap-4 py-0.5">
                    <dt className="text-muted-foreground">{t(label)}</dt>
                    <dd className="font-bold">{count}</dd>
                  </div>
                ),
              )}
            </dl>
          </section>
        );
      })}
    </div>
  );
}

/** How many people wrote on each platform. Read only when someone opens it. */
export function PlatformNumbers({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  return (
    <ClosedRows className="mt-10">
      <ClosedRow title={t("SocNumbers")} summary={t("SocNumbersNote")}>
        <LoadBoundary failed={t("SocNumbersFailed")}>
          <Numbers orgId={orgId} />
        </LoadBoundary>
      </ClosedRow>
    </ClosedRows>
  );
}
