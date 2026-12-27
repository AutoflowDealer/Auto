import type { Id } from "@/convex/_generated/dataModel";

export type Translate = (key: string) => string;

export type BankAccountSummary = {
  _id: Id<"bankAccounts">;
  name: string;
  currency: string;
  isActive: boolean;
};
