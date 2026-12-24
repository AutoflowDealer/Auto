import { redirect } from "next/navigation";

/**
 * The old sales list. It is the "sold cars" side of the Deals page now, with
 * every action it had. Kept as a route so that saved links to it still open the
 * same list; `/deals` carries the same `view:sales` guard this page had.
 */
export default async function SalesListPage({ params }: { params: Promise<{ orgId: string }> }) {
  const { orgId } = await params;
  redirect(`/${orgId}/deals?view=sold`);
}
