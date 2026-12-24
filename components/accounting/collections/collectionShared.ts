/** Row types and the date default that the Collections screen and its dialogs share. */

import { Doc } from "@/convex/_generated/dataModel";
import { todayDateInput } from "@/lib/dateInput";

export type ReceivableRow = Doc<"receivables"> & {
  customerName: string;
  vehicleLabel?: string;
};

export type ChequeRow = Doc<"postDatedCheques"> & {
  customerName: string;
  vehicleLabel?: string;
  receivableTitle?: string;
  /** SCRUM-447: the row has finance-company lineage; the drawer is named or unverified. */
  isFinanceCompanyCheque?: boolean;
  drawerName?: string | null;
  /** SCRUM-724: status of the sale this cheque was written for. */
  invoiceSaleStatus?: string;
};

export const todayInput = todayDateInput();
