/**
 * The sales and finance applications made from a quote. One read, used by the open quotes board to say how a
 * quote ended and by `quotes.updateQuoteStatus` to refuse closing one that a deal still uses
 * (docs/adr/2026-12-24-scrum1247-quote-close-needs-no-live-deal.md).
 */
import { ConvexError } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { assertNoPendingDepositRequest } from "./depositRequestGuards";
import { AppErrorCode, throwAppError } from "./errors";
import { isDeadApplication, isLiveSale } from "./quoteStep";
import { hasReadHeadroom } from "./transactionReadHeadroom";

/**
 * Rows up to and with the first one that settles the question, or all of them. Undefined when the
 * read budget ended first, so that a half-read history is never classified.
 */
export async function readUntil<Row>(ctx: QueryCtx, source: AsyncIterable<Row>, settles: (row: Row) => boolean) {
  const iterator = source[Symbol.asyncIterator]();
  const rows: Row[] = [];
  try {
    while (await hasReadHeadroom(ctx)) {
      const next = await iterator.next();
      if (next.done) return rows;
      rows.push(next.value);
      if (settles(next.value)) return rows;
    }
    return undefined;
  } finally {
    await iterator.return?.();
  }
}

/** The sales and applications that decide whether a quote ended. Undefined when they could not be read. */
export async function linksOf(ctx: QueryCtx, quote: Doc<"quotes">) {
  if (quote.supersededAt !== undefined) return { applications: [], sales: [] };
  const own = (row: Pick<Doc<"sales">, "orgId">) => row.orgId === quote.orgId;
  const rows = await readUntil(
    ctx,
    ctx.db.query("sales").withIndex("by_quote", (q) => q.eq("quoteId", quote._id)),
    (sale) => own(sale) && isLiveSale(sale)
  );
  if (!rows) return undefined;
  const sales = rows.filter(own);
  if (sales.some(isLiveSale)) return { applications: [], sales };
  const applications = await readUntil(
    ctx,
    ctx.db
      .query("financeApplications")
      .withIndex("by_org_quote", (q) => q.eq("orgId", quote.orgId).eq("quoteId", quote._id))
      .order("desc"),
    (application) => !isDeadApplication(application)
  );
  return applications && { applications, sales };
}

/**
 * EXPIRED is the last status of a quote, and a quote with that status takes no further deposit. So it is refused:
 * - while a deposit request waits on the quote, until that is confirmed, rejected or withdrawn (SCRUM-444 DA-03);
 * - while a sale or an application made from the quote is live, because closing it would stop that deal;
 * - when the history is too long to read, because it was not shown to be free of a live deal.
 */
export async function assertQuoteCanClose(ctx: QueryCtx, quote: Doc<"quotes">) {
  await assertNoPendingDepositRequest(ctx, { orgId: quote.orgId, quoteId: quote._id, action: "expire this quote" });
  const links = await linksOf(ctx, quote);
  if (!links) {
    console.error("quoteLinks.assertQuoteCanClose: read budget ended", quote._id);
    throw new ConvexError("An unexpected error occurred. Please try again later.");
  }
  if (links.sales.some(isLiveSale) || links.applications.some((application) => !isDeadApplication(application))) {
    // The same text is in lib/i18n/domains/cashBalanceApprovalErrors.ts as ServerError_<code> (EN + AR).
    throwAppError(
      AppErrorCode.QUOTE_HAS_LIVE_DEAL,
      "This quote has a deal or a sale, so it cannot be closed. Nothing has been changed."
    );
  }
}
