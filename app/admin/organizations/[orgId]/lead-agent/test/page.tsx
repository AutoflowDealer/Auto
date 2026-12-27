"use client";

import { useParams } from "next/navigation";
import { LeadAgentPlayground } from "@/components/admin/ai/LeadAgentPlayground";
import type { Id } from "@/convex/_generated/dataModel";

export default function AdminTestLeadAgentPage() {
  const { orgId } = useParams<{ orgId: Id<"organizations"> }>();
  return <LeadAgentPlayground orgId={orgId} backHref={`/admin/organizations/${orgId}/lead-agent`} />;
}
