import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import type { convexTestWithComponents } from "./convexTest";

type Actor = ReturnType<ReturnType<typeof convexTestWithComponents>["withIdentity"]>;

/** The cutoff and the sale each need an open year. Seed oldest first so the
 * parity fixture's earlier closed snapshot always predates both postings. */
export async function openSaleYears(asUser: Actor, orgId: Id<"organizations">, offset: number) {
  const now = Date.now();
  const saleDate = now + offset;
  const first = new Date(Math.min(now, saleDate)).getUTCFullYear();
  const last = new Date(Math.max(now, saleDate)).getUTCFullYear();
  for (const fiscalYear of new Set([first, last])) {
    const periodId = await asUser.mutation(api.accountingPeriods.create, {
      orgId, fiscalYear, periodNumber: 1,
      startDate: Date.UTC(fiscalYear, 0, 1), endDate: Date.UTC(fiscalYear + 1, 0, 1) - 1,
    });
    await asUser.mutation(api.accountingPeriods.open, { orgId, periodId });
  }
  return saleDate;
}
