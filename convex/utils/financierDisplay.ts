import type { Doc } from "../_generated/dataModel";
import { manualPayerLabel } from "./manualFinancePayer";
import { settlementPayer } from "./vehicleOwnership";

/** The financier's name and translation key, as the Deals list shows them. */
export function financierDisplay(
  app: Doc<"financeApplications">,
  company: Doc<"financeCompanies"> | null,
  quote: Doc<"quotes"> | null,
): { companyName: string; companyLabelKey: string | null } {
  // Through the shared resolver, not a fourth hand-rolled reading of the
  // same rule — the list has been corrected twice already for exactly that.
  const payerLabel = manualPayerLabel(app);
  const payer = settlementPayer({
    quoteMode: app.quoteModeAtSubmission ?? quote?.mode,
    financeCompanyId: app.companyId,
    manualProviderName: payerLabel,
  });
  // Trimmed, matching `settlementPayer` — `saveQuote` applies no trim, so
  // a whitespace-only provider name is reachable, and raw truthiness
  // would render it as a blank cell while the resolver correctly called
  // the payer unnamed.
  const manualProviderName = payerLabel?.trim() || undefined;

  return {
    // Not `company ? company.name : "Cash / Direct"`. A
    // MANUAL_FINANCE_COMPANY deal has no company row by construction, so
    // every one of them was listed as "Cash / Direct" — on a screen whose
    // whole subject is financed deals, and where "Direct" is now also the
    // name of the other settlement route. The operator finds the deal
    // here before opening it.
    // The nameless cases come back as a key the client translates —
    // returning English here put "Finance provider" and "Lease" into the
    // Arabic UI.
    //
    // `companyName` still carries a displayable string in every case, and
    // must never be empty: the MOBILE list renders it directly
    // (`apps/mobile/src/features/workspace/modules/applications.tsx`)
    // and knows nothing about the key, so an empty string would leave a
    // dangling separator there — and the mobile bundle publishes over
    // the air on merge. The web client prefers the key and translates.
    //
    // It is also what the list searches, so a manual provider's name
    // being the value here is what lets an operator find the deal by it.
    companyName:
      company?.name ??
      manualProviderName ??
      (!payer.external
        ? "Cash / Direct"
        : payer.counterparty === null &&
            payer.unidentifiedReason === "LEASE"
          ? "Lease"
          : "Finance provider"),
    companyLabelKey:
      (company?.name ?? manualProviderName)
        ? null
        : !payer.external
          ? "CashOrDirect"
          : payer.counterparty === null &&
              payer.unidentifiedReason === "LEASE"
            ? "LeaseFinancing"
            : "UnnamedFinanceProvider",
  };
}
