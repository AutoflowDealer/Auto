/**
 * Whether a saved quote is still open and whose step is next, or how it ended. One rule, read from the
 * writers of the rows it looks at (docs/adr/2026-12-23-scrum1207-open-quotes-board.md): the board, its
 * counts and the older list all use it.
 */
import type { Doc, Id } from "../_generated/dataModel";
import { isCashDealApplication } from "./cashDealApplication";
import { isRetiredDealMode } from "./dealModes";

export type QuoteStep = "SEND" | "CUSTOMER_ANSWER" | "START_APPLICATION" | "MAKE_DEAL" | "CONFIRM_DEPOSIT" | "CLOSE";
export type WaitingOn = "US" | "CUSTOMER" | "ACCOUNTANT";

export type QuoteState =
  | { state: "OPEN"; step: QuoteStep; waitingOn: WaitingOn; since?: number }
  | {
      state: "ENDED";
      outcome: "REPLACED" | "DEAL" | "CLOSED" | "APPLICATION_ENDED";
      applicationId?: Id<"financeApplications">;
      saleId?: Id<"sales">;
    };

type Quote = Pick<Doc<"quotes">, "status" | "mode" | "companyId" | "supersededAt" | "createdAt">;
type Application = Pick<
  Doc<"financeApplications">,
  "_id" | "status" | "companyId" | "quoteModeAtSubmission" | "finalizedSaleId" | "vehicleHandoverAt"
>;
type Links = {
  applications: Application[];
  sales: Pick<Doc<"sales">, "_id" | "status" | "isDeleted">[];
  /** When a deposit request still waiting for the accountant was made. */
  depositRequestedAt?: number;
};

const isDead = (app: Application) =>
  app.finalizedSaleId === undefined && (app.status === "REJECTED" || app.status === "CANCELLED");

/** The deposit intake rule: a cash quote may be used again after its undelivered cash application is cancelled. */
const reusableCashQuote = (quote: Quote, applications: Application[]) =>
  quote.mode === "CASH" &&
  applications.every(
    (app) =>
      app.quoteModeAtSubmission === "CASH" &&
      app.companyId === undefined &&
      app.status === "CANCELLED" &&
      app.vehicleHandoverAt === undefined
  );

/** No finance company and a cash mode, or none recorded. */
export const isCashQuote = (quote: Pick<Quote, "companyId" | "mode">) =>
  isCashDealApplication({ companyId: quote.companyId }, quote.mode);

function openStep(quote: Quote, depositRequestedAt: number | undefined): QuoteState {
  const open = (step: QuoteStep, waitingOn: WaitingOn, since?: number): QuoteState => ({
    state: "OPEN",
    step,
    waitingOn,
    ...(since !== undefined && { since }),
  });
  if (isRetiredDealMode(quote.mode)) return open("CLOSE", "US");
  if (depositRequestedAt !== undefined) return open("CONFIRM_DEPOSIT", "ACCOUNTANT", depositRequestedAt);
  if (quote.status === "DRAFT") return open("SEND", "US", quote.createdAt);
  if (quote.status === "SHARED") return open("CUSTOMER_ANSWER", "CUSTOMER");
  return open(isCashQuote(quote) ? "MAKE_DEAL" : "START_APPLICATION", "US");
}

export function quoteState(quote: Quote, { applications, sales, depositRequestedAt }: Links): QuoteState {
  if (quote.supersededAt !== undefined) return { state: "ENDED", outcome: "REPLACED" };
  const sale = sales.find((row) => !row.isDeleted && row.status !== "CANCELLED");
  if (sale) return { state: "ENDED", outcome: "DEAL", saleId: sale._id };
  const live = applications.find((app) => !isDead(app));
  if (live) return { state: "ENDED", outcome: "DEAL", applicationId: live._id };
  if (quote.status === "EXPIRED") return { state: "ENDED", outcome: "CLOSED" };
  if (applications.length > 0 && !reusableCashQuote(quote, applications)) {
    return { state: "ENDED", outcome: "APPLICATION_ENDED", applicationId: applications[0]._id };
  }
  return openStep(quote, depositRequestedAt);
}
