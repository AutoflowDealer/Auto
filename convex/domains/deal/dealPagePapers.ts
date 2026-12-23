/**
 * SCRUM-1206: who can move the deal's required papers forward now. The step is offered if and only if a command in
 * `convex/documents.ts` would accept this person on a required paper still outstanding: uploading takes either papers
 * permission, an uploaded paper moves only by verifying, and a rule with no row needs the deal's quote
 * (`ensureApplicationDocument`). Asked only on statuses where the deal is in flight, so no command refuses for that.
 */
import type { Doc } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { PERMISSIONS, isSystemOwnerRole, type Permission } from "../../utils/permissions";
import { outstandingRequiredDocuments } from "./statusRefusals";

/** What this person holds, or `null` when no document command accepts them at all. */
function papersPermissions(role: Doc<"roles">) {
  const holds = (permission: Permission) => isSystemOwnerRole(role) || role.permissions.includes(permission);
  const verify = holds(PERMISSIONS.VERIFY_FINANCE_DOCUMENTS);
  return verify || holds(PERMISSIONS.CREATE_FINANCE_APPLICATION) ? { verify } : null;
}

async function readPapers(ctx: QueryCtx, app: Doc<"financeApplications">, { verify }: { verify: boolean }) {
  const quote = await ctx.db.get(app.quoteId);
  const ownQuote = quote && quote.orgId === app.orgId ? quote : null;
  const papers = await outstandingRequiredDocuments(ctx, app, ownQuote);
  const movable = papers.some(({ doc }) => {
    if (doc === undefined) return ownQuote !== null;
    return doc.status !== "UPLOADED" || verify;
  });
  return { papers, movable, quoteKnown: ownQuote !== null };
}

/** Whether to offer the papers beside another step. Papers that cannot be read offer nothing, and are logged. */
export async function offersPapers(ctx: QueryCtx, app: Doc<"financeApplications">, role: Doc<"roles">) {
  const permissions = papersPermissions(role);
  if (!permissions) return false;
  try {
    return (await readPapers(ctx, app, permissions)).movable;
  } catch (error) {
    console.error(error);
    return false;
  }
}

/** The answer when the papers are the step the deal stands on. */
export async function papersStepAnswer(ctx: QueryCtx, app: Doc<"financeApplications">, role: Doc<"roles">) {
  const step = { action: "COMPLETE_PAPERS" as const };
  const wait = (waitingOn: "CUSTOMER" | "DOCUMENT_VERIFIER") =>
    ({ now: { ...step, kind: "WAIT" as const, waitingOn, since: null }, blockers: [] });
  const unknown = (error: unknown) => {
    console.error(error);
    return { now: { ...step, kind: "UNKNOWN" as const }, blockers: [] };
  };
  const permissions = papersPermissions(role);
  // Someone who can move no paper gets one fixed answer and nothing is evaluated for them.
  if (!permissions) return wait("CUSTOMER");
  try {
    const { papers, movable, quoteKnown } = await readPapers(ctx, app, permissions);
    if (movable) return { now: { ...step, kind: "DO" as const }, blockers: [] };
    // Without the deal's own quote a lender's papers are left out of the list, so whom it waits on cannot be told.
    if (!quoteKnown) return unknown(new Error("The deal's own quote cannot be read, so its lender papers are unknown."));
    if (papers.length === 0) {
      return unknown(new Error("The rail shows a paper outstanding and the approval check finds none."));
    }
    return wait(papers.every(({ doc }) => doc?.status === "UPLOADED") ? "DOCUMENT_VERIFIER" : "CUSTOMER");
  } catch (error) {
    return unknown(error);
  }
}
