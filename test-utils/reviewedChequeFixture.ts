/**
 * SCRUM-974: the financed deal and its finance-company cheque that the reviewed-state and the cockpit suites share.
 * The test file passes its own module glob, and keeps its own door mocks.
 */
import { expect } from "vitest";
import { registerHandover } from "./convexTest";
import { dbSnapshot } from "./dbSnapshot";
import {
  approved, finalizeAsOwner, G, insertReceiptBank, legacyFinancingMinor, SCALE, seedFinancedDealership,
} from "./financedDealFixture";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";
import type { Doc, Id } from "../convex/_generated/dataModel";

export const PERMS = [
  "create:sales", "view:sales", "view:vehicles", "edit:vehicles", "view:customers", "approve:requests",
  "view:finance_applications", "create:finance_application", "review:finance_application",
  "approve:finance_application", "finalize:financed_deal", "confirm:finance_disbursement", "verify:finance_documents",
  "register:vehicle_handover", "register:expected_payment", "manage:finance", "view:finance",
];
export const CHANGED = "CHEQUE_CHANGED_SINCE_REVIEW";
export const FACE = { amountMinor: G, currency: "JOD" };
export const key = () => crypto.randomUUID();

export function reviewedChequeFixture(modules: Record<string, () => Promise<unknown>>) {
  async function seed(tag: string) {
    const s = await seedFinancedDealership(tag, {
      modules, ownerPerms: PERMS, actors: {
        viewer: ["view:sales"],
        // May confirm a disbursement and may not see finance figures (the default MANAGER role).
        confirmer: ["view:sales", "confirm:finance_disbursement", "view:cost_price"],
        // May manage money and may not see finance figures (only a custom role can be shaped so).
        blindManager: ["view:sales", "manage:finance"],
        // Sees finance and may clear and confirm, until a test takes the finance view away.
        reviewer: ["view:sales", "view:finance", "manage:finance", "confirm:finance_disbursement"],
        // The other mixes of the three permissions that decide what the cockpit serves about a cheque.
        financeViewer: ["view:sales", "view:finance"],
        blindBoth: ["view:sales", "manage:finance", "confirm:finance_disbursement"],
        financeManager: ["view:sales", "view:finance", "manage:finance"],
        financeConfirmer: ["view:sales", "view:finance", "confirm:finance_disbursement"],
      }, label: "S974", vinPrefix: "VIN974",
    });
    const snapshot = () => dbSnapshot(s.t, Object.keys(schema.tables));
    /** The call is refused with `code` and no row of any table changes. */
    const refused = async (call: () => Promise<unknown>, code: string = CHANGED) => {
      const before = await snapshot();
      await expect(call()).rejects.toMatchObject({ data: { code } });
      expect(await snapshot()).toEqual(before);
    };
    const cheque = (chequeId: Id<"postDatedCheques">) => s.t.run((ctx) => ctx.db.get(chequeId));
    return { ...s, snapshot, refused, cheque };
  }

  /** A financed deal whose finance-company cheque is HELD, APPROVED or finalized (CLOSED). */
  async function dealCheque(tag: string, finalize: boolean) {
    const s = await seed(tag);
    const { orgId } = s;
    const applicationId = await approved(s);
    await s.owner.as.mutation(api.financingEconomics.recordSubmittedQuotation, {
      orgId, applicationId, submittedQuotationMinor: G, source: "MANUAL_ENTRY",
    });
    await s.approver.as.mutation(api.financingEconomics.approveDealerPurchaseAmount, {
      orgId, applicationId, approvedAmountMinor: G, approvedFinancingAmountMinor: legacyFinancingMinor(G, 100),
      basis: "MANUAL", notes: "Approved at the quotation.",
    });
    await registerHandover(s.owner.as, api, orgId, applicationId);
    const register = (chequeNumber: string) =>
      s.owner.as.mutation(api.applications.registerExpectedPayment, {
        orgId, applicationId, method: "CHEQUE", expectedDate: Date.now(),
        chequeDetails: { bank: "Arab Bank", chequeNumber }, faceAmount: (G / SCALE).toFixed(3),
      });
    await register(`${tag}-1`);
    const rows = () =>
      s.t.run(async (ctx) =>
        (await ctx.db.query("postDatedCheques").withIndex("by_application", (q) => q.eq("applicationId", applicationId)).collect())
          .sort((a, b) => a._creationTime - b._creationTime));
    if (finalize) {
      await s.owner.as.mutation(api.financeDealCosts.recordLegalInvoice, {
        orgId, applicationId, legalInvoiceAmountMinor: G, legalInvoiceNumber: `INV-${tag}`,
        legalInvoiceDate: Date.now(), issuedTo: "FINANCE_COMPANY",
      });
      const feeId = await s.owner.as.mutation(api.financeDealCosts.recordDealFee, {
        expectedCurrency: "JOD", idempotencyKey: key(), orgId, applicationId, feeType: "OTHER_CLOSING_EXPENSE",
        paidBy: "DEALER", paidTo: "OTHER", accountingTreatment: "SELLING_EXPENSE", deductedFromSettlement: false,
        actualAmountMinor: 0, description: "No closing costs.",
      });
      await s.owner.as.mutation(api.financeDealCosts.reconcileDealFee, {
        orgId, feeId, notes: "Matched.", expectedActualAmountMinor: 0, expectedActualEvidenceRevision: 0,
      });
      await s.t.run((ctx) => ctx.db.patch(applicationId, { customerFirstPaymentMinor: 0 }));
      await finalizeAsOwner(s, applicationId);
    }
    const bankAccountId = await insertReceiptBank(s);
    const confirm = (idempotencyKey: string, reviewed: object = {}, as = s.owner.as) =>
      as.mutation(api.applications.confirmDisbursement, {
        orgId, applicationId, disbursedAmountMinor: G, bankAccountId, idempotencyKey, ...reviewed,
      });
    const correct = (reviewed: object = {}) =>
      s.owner.as.mutation(api.applications.correctExpectedPayment, {
        orgId, applicationId, reason: "Cheque exchanged", ...reviewed,
      });
    const [first] = await rows();
    return { ...s, applicationId, bankAccountId, register, rows, confirm, correct, first };
  }

  /** A second row on the deal, copied from its cheque. */
  const insertCopy = (d: Awaited<ReturnType<typeof dealCheque>>, patch: Partial<Doc<"postDatedCheques">> = {}) =>
    d.t.run(async (ctx) => {
      const { _id, _creationTime, ...copy } = (await ctx.db.get(d.first._id))!;
      return await ctx.db.insert("postDatedCheques", { ...copy, chequeNumber: "copy", ...patch });
    });

  return { seed, dealCheque, insertCopy };
}
