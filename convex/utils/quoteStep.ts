/**
 * Whether a saved quote is still open and whose step is next, or how it ended. One rule, read from the
 * writers of the rows it looks at (docs/adr/2026-12-23-scrum1207-open-quotes-board.md): the board, its
 * counts and the older list all use it.
 */
import type { Doc, Id } from "../_generated/dataModel";
import { isCashDealApplication } from "./cashDealApplication";
import { isRetiredDealMode } from "./dealModes";

export type QuoteStep =
  | "SEND"
  | "CUSTOMER_ANSWER"
  | "START_APPLICATION"
  | "MAKE_DEAL"
  | "DIRECT_SALE"
  | "CONFIRM_DEPOSIT"
  | "CLOSE";
export type WaitingOn = "US" | "CUSTOMER" | "ACCOUNTANT";

export type QuoteState =
  | { state: "OPEN"; step: QuoteStep; waitingOn: WaitingOn; since?: number }
  | {
      state: "ENDED";
      outcome: "REPLACED" | "DEAL" | "CLOSED" | "APPLICATION_ENDED";
      applicationId?: Id<"financeApplications">;
      saleId?: Id<"sales">;
    };

type Quote = Pick<Doc<"quotes">, "status" | "mode" | "companyId" | "supersededAt">;
type Application = Pick<
  Doc<"financeApplications">,
  "_id" | "status" | "companyId" | "quoteModeAtSubmission" | "finalizedSaleId" | "vehicleHandoverAt"
>;
type Links = {
  applications: Application[];
  sales: Pick<Doc<"sales">, "_id" | "status" | "isDeleted">[];
  /** When a deposit request still waiting for the accountant was made. */
  depositRequestedAt?: number;
  /** False when a car of the quote is missing, another organisation's, deleted, sold or archived. */
  carsLive?: boolean;
  /** True when the quote's lines or cars are ones a cash deal refuses to be opened for. */
  cashDealRefused?: boolean;
};

/** A refused or cancelled application is over, even when it keeps the sale it had made. */
export const isDeadApplication = (app: Pick<Application, "status">) =>
  app.status === "REJECTED" || app.status === "CANCELLED";

export const isLiveSale = (sale: Pick<Doc<"sales">, "status" | "isDeleted">) =>
  !sale.isDeleted && sale.status !== "CANCELLED";

/** The deposit intake rule: a cash quote may be used again after its undelivered cash application is cancelled. */
const reusableCashQuote = (quote: Quote, applications: Application[]) =>
  quote.mode === "CASH" &&
  applications.every(
    (app) =>
      app.quoteModeAtSubmission === "CASH" &&
      app.companyId === undefined &&
      app.status === "CANCELLED" &&
      app.finalizedSaleId === undefined &&
      app.vehicleHandoverAt === undefined
  );

/** No finance company and a cash mode, or none recorded. */
export const isCashQuote = (quote: Pick<Quote, "companyId" | "mode">) =>
  isCashDealApplication({ companyId: quote.companyId }, quote.mode);

function openStep(quote: Quote, links: Links): QuoteState {
  const { applications, depositRequestedAt, carsLive = true, cashDealRefused = false } = links;
  const open = (step: QuoteStep, waitingOn: WaitingOn, since?: number): QuoteState => ({
    state: "OPEN",
    step,
    waitingOn,
    ...(since !== undefined && { since }),
  });
  // First: the quote cannot even be closed while a request is waiting.
  if (depositRequestedAt !== undefined) return open("CONFIRM_DEPOSIT", "ACCOUNTANT", depositRequestedAt);
  if (isRetiredDealMode(quote.mode)) return open("CLOSE", "US");
  // Sending, accepting and selling are refused for a car that is gone.
  if (!carsLive) return open("CLOSE", "US");
  if (quote.status === "SHARED") return open("CUSTOMER_ANSWER", "CUSTOMER");
  // No time: a quote can go back to draft, and when it did is not stored.
  if (quote.status === "DRAFT") return open("SEND", "US");
  if (!isCashQuote(quote)) return open("START_APPLICATION", "US");
  // A cash deal also cannot be opened on a quote that already has an application, cancelled or not.
  return open(applications.length > 0 || cashDealRefused ? "DIRECT_SALE" : "MAKE_DEAL", "US");
}

/** The live sale or application made from the quote. The board and the refusal to close a quote both use it. */
export function liveDealOf({ applications, sales }: Pick<Links, "applications" | "sales">) {
  const sale = sales.find(isLiveSale);
  if (sale) return { saleId: sale._id };
  const live = applications.find((app) => !isDeadApplication(app));
  return live && { applicationId: live._id };
}

export function quoteState(quote: Quote, links: Links): QuoteState {
  const { applications, sales } = links;
  if (quote.supersededAt !== undefined) return { state: "ENDED", outcome: "REPLACED" };
  const deal = liveDealOf(links);
  if (deal) return { state: "ENDED", outcome: "DEAL", ...deal };
  if (quote.status === "EXPIRED") return { state: "ENDED", outcome: "CLOSED" };
  if (applications.length > 0 && !reusableCashQuote(quote, applications)) {
    return { state: "ENDED", outcome: "APPLICATION_ENDED", applicationId: applications[0]._id };
  }
  return openStep(quote, links);
}
