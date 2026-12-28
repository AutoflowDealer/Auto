"use client";
import { use } from "react";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { MemberPage } from "@/components/team/MemberPage";
import { PERMISSIONS as P } from "@/lib/permissions";

export default function MemberRoute({ params }: Readonly<{ params: Promise<{ membershipId: string }> }>) {
  const { membershipId } = use(params);
  return (
    <RoleGuard permissions={[P.VIEW_USERS]}>
      <MemberPage linkValue={membershipId} />
    </RoleGuard>
  );
}
