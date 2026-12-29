import type { Id } from "@/convex/_generated/dataModel";

export type BankAccountSummary = {
  _id: Id<"bankAccounts">;
  name: string;
  currency: string;
  isActive: boolean;
};
