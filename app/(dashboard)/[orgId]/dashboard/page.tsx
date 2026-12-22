"use client";

import { useEffect } from "react";
import { useQuery } from "convex/react";
import { useRouter } from "next/navigation";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { ShowroomSkeleton } from "@/components/dashboard/showroom/Frame";
import { DashboardPanel } from "@/components/dashboard/showroom/ReadFailure";
import { ShowroomDashboard } from "@/components/dashboard/showroom/ShowroomDashboard";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";

function Workspace({ orgId }: { orgId: Id<"organizations"> }) {
  const { t } = useLanguage();
  const router = useRouter();
  const member = useQuery(api.memberships.getMyMembership, { orgId });
  const role = member?.roleName?.toUpperCase();
  const destination =
    role === "SALES" || role === "SALESPERSON"
      ? "sales"
      : role === "RECEPTION"
        ? "leads"
        : role === "ACCOUNTANT" || role === "SENIOR_ACCOUNTANT"
          ? "accounting"
          : null;
  useEffect(() => {
    if (destination) router.replace("/" + orgId + "/" + destination);
  }, [destination, orgId, router]);
  if (member === undefined || destination) return <ShowroomSkeleton label={t("Loading")} />;
  if (!member) return <p>{t("NoPermissionDashboard")}</p>;
  return (
    <RoleGuard permissions={[]}>
      <ShowroomDashboard orgId={orgId} member={member} />
    </RoleGuard>
  );
}

export default function DashboardPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return activeOrgId ? (
    <DashboardPanel key={activeOrgId} label={t("Dashboard")}>
      <Workspace orgId={activeOrgId} />
    </DashboardPanel>
  ) : (
    <ShowroomSkeleton label={t("Loading")} />
  );
}
