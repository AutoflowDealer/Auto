"use client";

import { useParams } from "next/navigation";
import { LeadAgentPlayground } from "@/components/admin/ai/LeadAgentPlayground";
import { RoleGuard } from "@/components/auth/RoleGuard";
import type { Id } from "@/convex/_generated/dataModel";

export default function TestLeadAgentPage() {
  const { orgId } = useParams<{ orgId: Id<"organizations"> }>();
  return (
    <RoleGuard permissions={["edit:leads"]}>
      <LeadAgentPlayground orgId={orgId} backHref={`/${orgId}/social-inbox`} />
    </RoleGuard>
  );
}
