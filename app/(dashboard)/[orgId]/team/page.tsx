"use client";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { TeamPage } from "@/components/team/TeamPage";
import { PERMISSIONS as P } from "@/lib/permissions";

export default function TeamRoute() {
  return (
    <RoleGuard permissions={[P.VIEW_USERS]}>
      <TeamPage />
    </RoleGuard>
  );
}
