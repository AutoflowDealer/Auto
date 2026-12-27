"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SocialQueueView } from "@/components/social-inbox/SocialQueueView";
import { Button } from "@/components/ui/button";
import { usePermissions } from "@/hooks/use-permissions";
export default function SocialInboxPage() {
  const { orgId } = useParams<{ orgId: string }>();
  const { t } = useLanguage();
  const { isOwner, hasPermission } = usePermissions();
  return (
    <RoleGuard permissions={["view:leads"]}>
      {(isOwner || hasPermission("edit:leads")) && (
        <div className="mb-3 flex justify-end">
          <Button variant="outline" asChild>
            <Link href={`/${orgId}/social-inbox/test-assistant`}>{t("AiAdminPlaygroundTitle")}</Link>
          </Button>
        </div>
      )}
      <SocialQueueView />
    </RoleGuard>
  );
}
