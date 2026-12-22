import { IN_FLIGHT_FINANCE_STATUSES } from "../../utils/financeStatuses";
import { ConvexError } from "convex/values";
import { type MutationCtx } from "../../_generated/server";
import { type Doc, type Id } from "../../_generated/dataModel";
import { releaseHoldForApplicationQuote } from "../../utils/depositHelpers";
import { getOrgCurrency } from "../../accounting/workflowHooks";
import { assertSupportedDenomination } from "../../utils/money";
import {
  creditDecisionForStatus,
  handoverStatusForFacts,
} from "../../utils/financingEconomics";
import { resolveCreationEconomicsInputs } from "../../utils/creationEconomics";
import { releaseRootsForApplicationQuote } from "./cancellationTeardown";
import { type TenantAuthContext } from "../../utils/tenancy";
import { writeAuditLog } from "../../utils/auditLog";
import { throwFirstRefusal } from "./refusals";
import { approvalRefusals, rejectionRefusals, transitionRefusals } from "./statusRefusals";

type RepairQuoteEconomicsLineageInput = {
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  expectedCurrency: string;
  dryRun: boolean;
};

/**
 * Repairs quote economics for an in-flight application created before those
 * facts were snapshotted. Dry-run and apply share the same guarded path; the
 * apply fills only absent values and records each field in the override audit.
 */
export async function executeRepairQuoteEconomicsLineage(
  ctx: MutationCtx,
  args: RepairQuoteEconomicsLineageInput,
  app: Doc<"financeApplications">,
  quote: Doc<"quotes">,
  user: Doc<"users">,
) {
  if (!IN_FLIGHT_FINANCE_STATUSES.includes(app.status)) {
    throw new ConvexError(
      "Only an in-flight finance application can have quote lineage repaired.",
    );
  }
  if (
    app.submittedQuotationMinor !== undefined ||
    app.approvedDealerPurchaseAmountMinor !== undefined ||
    app.disbursedAt !== undefined ||
    app.finalizedSaleId !== undefined
  ) {
    throw new ConvexError(
      "Quotation, approval, disbursement, or finalization evidence already exists. Reconcile this application manually.",
    );
  }

  const orgCurrency = await getOrgCurrency(ctx, args.orgId);
  const expectedCurrency = args.expectedCurrency.trim().toUpperCase();
  if (!expectedCurrency || orgCurrency !== expectedCurrency) {
    throw new ConvexError(
      `Expected denomination ${expectedCurrency || "(blank)"} does not match the organization denomination ${orgCurrency}.`,
    );
  }
  if (
    app.economicsCurrency !== undefined &&
    app.economicsCurrency !== expectedCurrency
  ) {
    throw new ConvexError(
      `The application is already denominated in ${app.economicsCurrency}; it cannot be repaired as ${expectedCurrency}.`,
    );
  }
  if (app.companyId && !app.companyRuleSnapshot) {
    throw new ConvexError(
      "The application's frozen finance-company policy is missing. Reconcile the policy snapshot before repairing quotation economics.",
    );
  }
  assertSupportedDenomination(
    expectedCurrency,
    "repairing quote economics lineage",
  );

  const {
    targetSellingAmountMinor,
    customerFirstPaymentMinor,
    dealerBorneExpensesMinor,
  } = resolveCreationEconomicsInputs({
    quote,
    companyRuleSnapshot: app.companyRuleSnapshot,
    currency: expectedCurrency,
  });
  const expected = {
    economicsCurrency: expectedCurrency,
    targetSellingAmountMinor,
    targetNetProceedsMinor: targetSellingAmountMinor,
    customerFirstPaymentMinor,
    estimatedDealerBorneExpensesMinor: dealerBorneExpensesMinor,
    estimatedClosingExpensesMinor: dealerBorneExpensesMinor,
  };
  const existing = {
    economicsCurrency: app.economicsCurrency,
    targetSellingAmountMinor: app.targetSellingAmountMinor,
    targetNetProceedsMinor: app.targetNetProceedsMinor,
    customerFirstPaymentMinor: app.customerFirstPaymentMinor,
    estimatedDealerBorneExpensesMinor: app.estimatedDealerBorneExpensesMinor,
    estimatedClosingExpensesMinor: app.estimatedClosingExpensesMinor,
  };
  for (const field of Object.keys(expected) as Array<keyof typeof expected>) {
    if (existing[field] !== undefined && existing[field] !== expected[field]) {
      throw new ConvexError(
        `${field} disagrees with the originating quote. No repair was applied.`,
      );
    }
  }
  const missing = (
    Object.keys(expected) as Array<keyof typeof expected>
  ).filter((field) => existing[field] === undefined);
  if (args.dryRun || missing.length === 0) {
    return { applied: false, missing, expected };
  }

  const now = Date.now();
  await ctx.db.patch(app._id, {
    ...(app.economicsCurrency === undefined
      ? { economicsCurrency: expected.economicsCurrency }
      : {}),
    ...(app.targetSellingAmountMinor === undefined
      ? { targetSellingAmountMinor: expected.targetSellingAmountMinor }
      : {}),
    ...(app.targetNetProceedsMinor === undefined
      ? { targetNetProceedsMinor: expected.targetNetProceedsMinor }
      : {}),
    ...(app.customerFirstPaymentMinor === undefined
      ? { customerFirstPaymentMinor: expected.customerFirstPaymentMinor }
      : {}),
    ...(app.estimatedDealerBorneExpensesMinor === undefined
      ? {
          estimatedDealerBorneExpensesMinor:
            expected.estimatedDealerBorneExpensesMinor,
        }
      : {}),
    ...(app.estimatedClosingExpensesMinor === undefined
      ? {
          estimatedClosingExpensesMinor: expected.estimatedClosingExpensesMinor,
        }
      : {}),
    // See `economicsRevision` in the schema. The repair can fill the first payment the funding
    // split is derived from, so a stamp read before it must stop matching (SCRUM-394). It refuses
    // once approval evidence exists, so there is no stored split or reconciliation reason to recompute.
    economicsRevision: (app.economicsRevision ?? 0) + 1,
    updatedAt: now,
  });
  for (const field of missing) {
    await ctx.db.insert("financeApplicationOverrides", {
      orgId: args.orgId,
      applicationId: app._id,
      field,
      previousValue: undefined,
      newValue: String(expected[field]),
      reason: `Backfilled from originating quote ${quote._id} by explicit quote-lineage repair.`,
      changedBy: user._id,
      changedAt: now,
    });
  }
  return { applied: true, missing, expected };
}

type UpdateStatusInput = {
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  status:
    | "DRAFT"
    | "PENDING_DOCS"
    | "UNDER_REVIEW"
    | "APPROVED"
    | "REJECTED"
    | "CLOSED";
};

export async function executeUpdateStatus(
  ctx: MutationCtx,
  args: UpdateStatusInput,
  app: Doc<"financeApplications">,
  auth: TenantAuthContext,
  requireStatusReview: () => Promise<unknown>,
  requireStatusApproval: () => Promise<unknown>,
  releaseRootIfNoLiveBasis: (
    ctx: MutationCtx,
    args: {
      orgId: Id<"organizations">;
      vehicleId: Id<"vehicles">;
      reason: string;
      decisionNow: number;
    },
  ) => Promise<void>,
) {
  await throwFirstRefusal(transitionRefusals(app, args.status));

  if (args.status === "UNDER_REVIEW" || args.status === "REJECTED") {
    await requireStatusReview();
  }

  if (args.status === "REJECTED") await throwFirstRefusal(rejectionRefusals(ctx, app));

  let approvedBy = app.approvedBy;
  let approvedAt = app.approvedAt;

  let approvedAsOwnerSelf = false;
  if (args.status === "APPROVED") {
    await requireStatusApproval();
    await throwFirstRefusal(approvalRefusals(ctx, { app, actor: auth }));
    // The list lets a salesperson through only as the owner approving their own cash deal.
    approvedAsOwnerSelf = auth.user._id === app.salespersonId;
    approvedBy = auth.user._id;
    approvedAt = Date.now();
  }

  const patchedAt = Date.now();
  const nextFacts = { ...app, status: args.status };
  await ctx.db.patch(args.applicationId, {
    status: args.status,
    updatedAt: patchedAt,
    approvedBy,
    approvedAt,
    // Every new approval states afresh whether it was an owner self-approval, so a flag left by an earlier one cannot go stale.
    ...(args.status === "APPROVED" ? { approvedAsOwnerSelf: approvedAsOwnerSelf ? (true as const) : undefined } : {}),
    // The dimensions have to move with the status that drives them. Setting
    // them once at creation and never again left a normally-completed deal
    // reading creditDecision=SUBMITTED and handoverStatus=BLOCKED forever,
    // with the backfill skipping it because creditDecision was already set —
    // a wrong value is harder to find than a missing one.
    creditDecision: creditDecisionForStatus(args.status),
    handoverStatus: handoverStatusForFacts(nextFacts),
    ...(args.status === "REJECTED" &&
    app.gapResolution === "PENDING_NEGOTIATION"
      ? { gapResolution: "FAILED" as const }
      : {}),
  });

  await ctx.db.insert("applicationStatusLog", {
    orgId: args.orgId,
    applicationId: args.applicationId,
    fromStatus: app.status,
    toStatus: args.status,
    changedBy: auth.user._id,
    changedAt: patchedAt,
  });
  if (approvedAsOwnerSelf) {
    await writeAuditLog(ctx, auth.user, {
      action: "APPROVE_OWN_CASH_APPLICATION",
      orgId: args.orgId,
      targetTable: "financeApplications",
      targetId: args.applicationId,
      after: { status: args.status, selfApprovedAsOwner: true },
    });
  }

  if (args.status === "REJECTED" && app.status !== "REJECTED") {
    await releaseHoldForApplicationQuote(ctx, {
      quoteId: app.quoteId,
      actorId: auth.user._id,
    });
    // The application has left the in-flight set and its quote's holds are
    // released, so this is the first moment the canonical answer can change.
    await releaseRootsForApplicationQuote(
      ctx,
      {
        orgId: args.orgId,
        quoteId: app.quoteId,
        decisionNow: patchedAt,
        reason: "finance application rejected",
      },
      releaseRootIfNoLiveBasis,
    );
  }
}
