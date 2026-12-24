import type { Id } from "@/convex/_generated/dataModel";
import { MessagesPageClient } from "@/components/messages/MessagesPageClient";

interface Props {
  params: Promise<{ orgId: string }>;
}

export default async function MessagesPage({ params }: Props) {
  const { orgId } = await params;
  return <MessagesPageClient orgId={orgId as Id<"organizations">} />;
}
