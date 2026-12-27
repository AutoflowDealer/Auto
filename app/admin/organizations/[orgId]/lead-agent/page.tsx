"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { LeadAgentPlayground } from "@/components/admin/ai/LeadAgentPlayground";
import { LeadShadowReplies } from "@/components/admin/ai/LeadShadowReplies";
import { PageHeader } from "@/components/admin/ui";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import type { Id } from "@/convex/_generated/dataModel";

function LeadAgentView() {
  const { t } = useLanguage();
  const { orgId } = useParams<{ orgId: Id<"organizations"> }>();
  const search = useSearchParams();
  const reviewHref = `/admin/organizations/${orgId}/lead-agent`;

  if (search.get("view") === "test") {
    return <LeadAgentPlayground orgId={orgId} backHref={reviewHref} />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("AiAdminShadowTitle")}
        description={t("AiAdminShadowDescription")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href={`${reviewHref}?view=test`}>{t("AiAdminPlaygroundTitle")}</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/admin/organizations/${orgId}`}>{t("AiAdminShadowBack")}</Link>
            </Button>
          </div>
        }
      />
      <LeadShadowReplies orgId={orgId} />
    </div>
  );
}

export default function LeadAgentRepliesPage() {
  return <Suspense><LeadAgentView /></Suspense>;
}
