import { formatDepositAmount } from "@/components/customers/customerDepositsPresentation";
import type { Customer } from "@/components/customers/customerView";
import { isolated } from "@/components/vehicles/list/lotWords";
import type { LotSaid } from "@/components/vehicles/list/useLotReads";
import type { Id } from "@/convex/_generated/dataModel";
import { moneyDisplayLabel } from "@/lib/moneyDisplay";
import { PERMISSIONS as P } from "@/lib/permissions";
import type { CustomerParts, CustomerRelations, Guarantor } from "./useCustomerReads";

/** What this person may see and do here. The server decides again on every read and every change. */
export type PageAccess = Readonly<{
  money: boolean;
  /** Deals, sales, quotes and deposits, with their amounts. */
  deals: boolean;
  leads: boolean;
  edit: boolean;
  remove: boolean;
  refund: boolean;
  addLead: boolean;
  addQuote: boolean;
  /** Turning a quote into a deal. */
  addDeal: boolean;
}>;

type Permission = (typeof P)[keyof typeof P];
export function pageAccess(may: (permission: Permission) => boolean): PageAccess {
  const deals = may(P.VIEW_SALES);
  return {
    money: may(P.VIEW_FINANCE),
    deals,
    leads: may(P.VIEW_LEADS),
    edit: may(P.EDIT_CUSTOMERS),
    remove: may(P.DELETE_CUSTOMERS),
    refund: deals && may(P.APPROVE_REQUESTS),
    addLead: may(P.CREATE_LEADS) || may(P.CREATE_LEADS_REQUEST),
    addQuote: deals && (may(P.CREATE_SALES) || may(P.CREATE_SALES_REQUEST)),
    addDeal: deals && may(P.CREATE_SALES),
  };
}

export type CustomerWindow =
  | Readonly<{ kind: "edit" | "remove" | "work" }>
  | Readonly<{ kind: "guarantor"; guarantor: Guarantor | null }>
  | Readonly<{ kind: "dropGuarantor"; guarantor: Guarantor }>
  | Readonly<{ kind: "refund"; depositId: Id<"deposits"> }>;

export type CustomerPageProps = Readonly<{
  orgId: Id<"organizations">;
  access: PageAccess;
  said: LotSaid;
  customer: Customer;
  parts: CustomerParts;
  open: (window: CustomerWindow) => void;
}>;

export type DepositRow = CustomerRelations["deposits"][number];
export const heldOf = (relations: CustomerRelations) => (relations.deposits ?? []).filter(({ status }) => status === "HELD");

/** A deposit's own amount in its own currency, always with all its decimals (SCRUM-858). */
export function depositMoney({ currency, locale }: LotSaid, deposit: DepositRow): string {
  const shown = formatDepositAmount(deposit, currency || undefined);
  return isolated(shown.currency ? `${shown.amount} ${moneyDisplayLabel(shown.currency, locale)}` : shown.amount);
}

/** The server writes these when it has no name to give. They are not names, and are not shown as one. */
const NO_NAME = new Set(["Unknown", "Unassigned", "Any"]);
export const realName = (name: string | null | undefined) => (name && !NO_NAME.has(name) ? name : null);
