"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { LeadShadowReplies } from "@/components/admin/ai/LeadShadowReplies";
import { PageHeader } from "@/components/admin/ui";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import type { Id } from "@/convex/_generated/dataModel";

export default function LeadAgentRepliesPage() {
  const { t } = useLanguage();
  const { orgId } = useParams<{ orgId: Id<"organizations"> }>();

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("AiAdminShadowTitle")}
        description={t("AiAdminShadowDescription")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href={`/admin/organizations/${orgId}/lead-agent/test`}>{t("AiAdminPlaygroundTitle")}</Link>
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
