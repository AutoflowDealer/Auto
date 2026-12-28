import { useEffect } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { money, type Said } from "../page/said";
import { NOTHING_LEFT, type Debt, type Left } from "./duesView";
import { useDebtsOf } from "./useDuesReads";

/**
 * Reads the debt of the open window for as long as the window is open. The row it was opened from may close, move to
 * the other group or leave the page meanwhile (SCRUM-1207). Convex answers the same question once, so while that row
 * is open too, this costs no second read.
 */
export function WatchDebt({ orgId, debt, said, onNow }: Readonly<{
  orgId: Id<"organizations">;
  debt: Debt;
  said: Said;
  /** Told what is left on the debt. `null`: it is not there any more, and why is not known. */
  onNow: (now: Left | null) => void;
}>) {
  const read = useDebtsOf(orgId, debt.customerId, said.today);
  useEffect(() => {
    if (read.state === "gone") return onNow(null);
    // Without an answer, what was last known stands.
    const owed = read.state === "ready" ? read.data.owed : undefined;
    if (!owed || read.state !== "ready") return;
    const item = owed.items.find(({ receivableId }) => receivableId === debt._id);
    if (item) {
      const amount = item.outstandingAmount;
      return onNow({ amount, words: money({ ...said, currency: read.data.currency }, amount) });
    }
    // It may lie past what was read.
    if (!owed.complete) return;
    // An invoice may have taken the debt over, so it is not called settled while one is open.
    onNow(owed.items.some(({ source }) => source === "INVOICE") ? null : NOTHING_LEFT);
  });
  return null;
}
