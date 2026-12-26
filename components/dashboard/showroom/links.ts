import { accountingHref } from "@/components/accounting/accountingParts";

/**
 * Every place the showroom dashboard sends people, in one list. Each is an
 * address only: opening it changes nothing, and the destination checks its own
 * permission.
 */
type NewSaleKind = "sale" | "cash" | "installment";

const deal = (orgId: string, item: { saleId: string | null; applicationId: string }, stage: string) =>
  item.saleId
    ? `/${orgId}/sales/${item.saleId}/deal?stage=${stage}`
    : `/${orgId}/applications/${item.applicationId}/deal?stage=${stage}`;

export const showroomLinks = {
  /** How they pay is asked inside; a link may already name it. */
  newSale: (orgId: string, kind: NewSaleKind = "sale") => `/${orgId}/sales?new=${kind}`,
  sale: (orgId: string, saleId: string) => `/${orgId}/sales/${saleId}/deal`,
  payout: (orgId: string, item: { saleId: string | null; applicationId: string }) => deal(orgId, item, "DISBURSEMENT"),
  delivery: (orgId: string, item: { applicationId: string }) =>
    `/${orgId}/applications/${item.applicationId}/deal?stage=HANDOVER`,
  /** A delivered deal opens at whichever step it has reached. */
  closing: (orgId: string, item: { applicationId: string }) => `/${orgId}/applications/${item.applicationId}/deal`,
  deals: (orgId: string) => `/${orgId}/deals`,
  quietLeads: (orgId: string) => `/${orgId}/leads?scope=quiet`,
  leads: (orgId: string) => `/${orgId}/leads`,
  /** Available cars, oldest first; `minAgeDays` narrows the list to the cars the dashboard counted. */
  stock: (orgId: string, minAgeDays?: number) =>
    `/${orgId}/vehicles?status=AVAILABLE&sort=oldest${minAgeDays === undefined ? "" : `&minAge=${minAgeDays}`}`,
  vehicles: (orgId: string) => `/${orgId}/vehicles`,
  transfers: (orgId: string) => `${accountingHref(orgId, "cash")}#bank-transfers`,
  receivables: (orgId: string) => accountingHref(orgId, "dues"),
  reports: (orgId: string) => `/${orgId}/reports`,
  customers: (orgId: string) => `/${orgId}/customers`,
};

/** The new sale a `?new=` value asks for, with the way to pay it names; null for anything else. */
export function requestedNewSale(value: string | null): { payment: "CASH" | "INSTALLMENT" | null } | null {
  if (value === "sale") return { payment: null };
  if (value === "cash") return { payment: "CASH" };
  if (value === "installment") return { payment: "INSTALLMENT" };
  return null;
}
