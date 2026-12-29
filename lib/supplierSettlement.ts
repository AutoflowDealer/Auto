// Client-safe entry point for the supplier settlement rule, like lib/orgBusinessDay.ts: components ask it here
// instead of reaching into convex/utils, and the rule itself stays in one place.
import type { Doc } from "@/convex/_generated/dataModel";
import { deriveSettlementStatus } from "@/convex/utils/supplierSettlement";

/**
 * Whether nothing is due to the supplier yet. No amount decides that, so none is handed over: the rule refuses a
 * currency it does not know, and such an account must still be readable.
 */
export const isNotYetDue = (payable: Doc<"vehicleSupplierPayables">): boolean =>
  deriveSettlementStatus({ ...payable, amountDue: 0 }) === "NOT_YET_DUE";
