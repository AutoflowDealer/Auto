/**
 * SCRUM-1206 delivery step 3.1: the refusals of a status change (`applications.updateStatus`) as ordered entries the
 * command and a later query both read. Every message below is the text the command threw before the move.
 * Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { seedCashApplicationDeal } from "../test-utils/cashApplicationDealFixture";
import { addQuoteVehicle, setOpenRoots } from "../test-utils/dealPageDecisionFixture";
import { newApplication, seedFinancedDealership } from "../test-utils/financedDealFixture";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { executeUpdateStatus } from "./domains/deal/applicationStatus";
import {
  approvalRefusals,
  rejectionRefusals,
  transitionRefusals,
  VALID_STATUS_TRANSITIONS,
  type FinanceApplicationStatus,
  type StatusRefusal,
} from "./domains/deal/statusRefusals";
import * as activeDocuments from "./utils/activeApplicationDocuments";
import * as depositGuards from "./utils/depositRequestGuards";
import { IN_FLIGHT_FINANCE_STATUSES } from "./utils/financeStatuses";
import { requireTenantAuth } from "./utils/tenancy";

const MODULES = import.meta.glob("./**/*.ts");
const PERMS = [
  "create:sales", "view:sales", "edit:sales", "view:vehicles", "create:vehicles", "edit:vehicles",
  "view:customers", "create:customers", "approve:requests", "view:finance_applications",
  "create:finance_application", "review:finance_application", "approve:finance_application",
  "view:finance", "manage:finance", "manage:settings",
];
const ACTORS = {
  viewer: ["view:sales", "view:finance_applications"],
  reviewer: ["view:sales", "view:finance_applications", "review:finance_application"],
  manager: ["view:sales", "view:finance_applications", "review:finance_application", "approve:finance_application"],
};

const CLOSED_TEXT = "An application is closed by finalizing the deal, not by setting its status. Use finalizeDeal.";
const transitionText = (from: string, to: string) => `Invalid finance application status transition: ${from} -> ${to}.`;
const REOPEN_TEXT =
  "This application has already left the finance pipeline and cannot be reopened yet. Start a new application for this deal.";
const CASH_REJECT = {
  code: "CASH_DEAL_CANNOT_BE_REJECTED",
  message: "A cash deal cannot be rejected, because no lender decides it. Cancel the deal instead. Nothing has been changed.",
};
const PENDING_REQUEST =
  "A deposit request is still waiting on this deal, so you cannot reject this application yet. Ask a manager or accountant to confirm receipt, reject the request, or have the requester withdraw it.";
const OWN_DEAL = "You cannot approve your own application";
const VEHICLE_NOT_FOUND = { code: "VEHICLE_NOT_FOUND", message: "Vehicle not found in this organization." };
const VEHICLE_DELETED = {
  code: "VEHICLE_DELETED",
  message: "This vehicle has been deleted and can no longer be quoted, reserved, sold or take a deposit.",
};
const DOCUMENTS = "Required finance documents must be verified or waived before approval: Salary letter";
const FORBIDDEN = /missing required permissions/i;
const lacks = (permission: string) => ({
  code: "FORBIDDEN",
  message: `Forbidden: Missing required permissions: ${permission}`,
});

type Target = "DRAFT" | "PENDING_DOCS" | "UNDER_REVIEW" | "APPROVED" | "REJECTED" | "CLOSED";

/** A financed application (PENDING_DOCS) through the real mutations. The owner is its salesperson. */
async function financedDeal(tag: string) {
  const s = await seedFinancedDealership(tag, {
    modules: MODULES, ownerPerms: PERMS, label: "S1206s", vinPrefix: "VIN1206S", actors: ACTORS,
  });
  const { quoteId, applicationId } = await newApplication(s);
  return { s, t: s.t, orgId: s.orgId, applicationId, quoteId, owner: s.owner, approver: s.approver };
}
type Deal = Pick<Awaited<ReturnType<typeof financedDeal>>, "t" | "orgId" | "applicationId" | "quoteId">;
type Actor = Awaited<ReturnType<typeof financedDeal>>["owner"];

/** A cash application, hand-seeded APPROVED by its fixture and put back under review here. */
async function cashDeal(tag: string, status: FinanceApplicationStatus = "UNDER_REVIEW") {
  const s = await seedCashApplicationDeal(tag, MODULES);
  await s.t.run((ctx) => ctx.db.patch(s.applicationId, { status }));
  return { s, t: s.t, orgId: s.orgId, applicationId: s.applicationId, quoteId: s.quoteId };
}

const patch = (d: Deal, fields: Record<string, unknown>) => d.t.run((ctx) => ctx.db.patch(d.applicationId, fields));
const row = (d: Deal) => d.t.run(async (ctx) => (await ctx.db.get(d.applicationId))!);
const setStatus = (d: Deal, actor: Actor, status: Target) =>
  actor.as.mutation(api.applications.updateStatus, { orgId: d.orgId, applicationId: d.applicationId, status });

/** Everything a refused status change must leave alone. */
const written = (d: Deal) =>
  d.t.run(async (ctx) => ({
    application: await ctx.db.get(d.applicationId),
    log: await ctx.db.query("applicationStatusLog").collect(),
    depositRequests: await ctx.db.query("depositRequests").collect(),
    audit: await ctx.db.query("adminAuditLog").collect(),
  }));

const addPendingDepositRequest = (d: Deal) =>
  d.t.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    await ctx.db.insert("depositRequests", {
      orgId: d.orgId, quoteId: d.quoteId, customerId: app.customerId, vehicleId: app.vehicleId, amount: 1,
      amountMinor: 1_000, currency: "JOD", status: "PENDING", requestedBy: app.salespersonId,
      requestedAt: Date.now(), idempotencyKey: "s1206-status-request",
    });
  });

const requireSalaryLetter = (d: Deal) =>
  d.t.run((ctx) =>
    ctx.db.insert("companyDocumentRules", { orgId: d.orgId, documentName: "Salary letter", isRequired: true }),
  );

const patchVehicle = (d: Deal, fields: { isDeleted: boolean }) =>
  d.t.run(async (ctx) => ctx.db.patch((await ctx.db.get(d.applicationId))!.vehicleId, fields));
const deleteVehicle = (d: Deal) => d.t.run(async (ctx) => ctx.db.delete((await ctx.db.get(d.applicationId))!.vehicleId));

type Group = "transition" | "rejection" | "approval";
/** Every entry of one group, read past the first as the later query will. */
async function entries(d: Deal, group: Group, o: { actor?: Actor; status?: FinanceApplicationStatus } = {}) {
  const run = o.actor?.as ?? d.t;
  return await run.run(async (ctx) => {
    const app = (await ctx.db.get(d.applicationId))!;
    let refusals: AsyncGenerator<StatusRefusal>;
    if (group === "transition") refusals = transitionRefusals(app, o.status!);
    else if (group === "rejection") refusals = rejectionRefusals(ctx, app);
    else refusals = approvalRefusals(ctx, { app, actor: await requireTenantAuth(ctx, d.orgId) });
    const read = [];
    for await (const { code, error } of refusals) read.push({ code, data: error.data });
    return read;
  });
}
const codes = async (...args: Parameters<typeof entries>) => (await entries(...args)).map((e) => e.code);

/** The error data a call refuses with, or `"ACCEPTED"`. */
async function thrownBy(call: Promise<unknown>): Promise<unknown> {
  try {
    await call;
  } catch (error) {
    return (error as { data?: unknown }).data;
  }
  return "ACCEPTED";
}

/** The command throws the group's first entry, it is the expected one, and nothing is written. */
async function expectFirst(
  d: Deal, actor: Actor, status: Target, group: Group, code: string, data: unknown,
) {
  const [first] = await entries(d, group, { actor, status });
  expect(first).toEqual({ code, data });
  const before = await written(d);
  expect(await thrownBy(setStatus(d, actor, status))).toEqual(data);
  expect(await written(d)).toEqual(before);
}

async function impersonate(d: Deal, actor: Actor) {
  await d.t.run(async (ctx) => {
    const membership = (await ctx.db.query("memberships").collect()).find(
      (m) => m.orgId === d.orgId && m.userId === actor.userId,
    )!;
    const grantId = await ctx.db.insert("impersonationGrants", {
      actorUserId: actor.userId, targetUserId: actor.userId, orgId: d.orgId, membershipId: membership._id,
      reason: "SCRUM-1206 regression", grantedAt: Date.now(), expiresAt: Date.now() + 60_000,
    });
    await ctx.db.patch(membership._id, { impersonationGrantId: grantId });
  });
}

describe("transition refusals", () => {
  test("CLOSED is not set here", async () => {
    const d = await financedDeal("closed");
    await patch(d, { status: "APPROVED" });
    await expectFirst(d, d.owner, "CLOSED", "transition", "CLOSED_BY_FINALIZING_ONLY", CLOSED_TEXT);
    expect(await codes(d, "transition", { status: "CLOSED" })).toEqual(["CLOSED_BY_FINALIZING_ONLY"]);
  });

  test("a transition that is not allowed", async () => {
    const d = await financedDeal("notallowed");
    await expectFirst(
      d, d.approver, "APPROVED", "transition", "TRANSITION_NOT_ALLOWED", transitionText("PENDING_DOCS", "APPROVED"),
    );
  });

  test("a rejected deal cannot be sent again", async () => {
    const d = await financedDeal("reopen");
    await setStatus(d, d.owner, "REJECTED");
    await expectFirst(d, d.owner, "PENDING_DOCS", "transition", "LEFT_THE_PIPELINE", REOPEN_TEXT);
    // Sending needs only the view permission, so this is also what a viewer is told.
    await expectFirst(d, d.s.actors.viewer, "PENDING_DOCS", "transition", "LEFT_THE_PIPELINE", REOPEN_TEXT);
  });

  /**
   * The reopen refusal sits in the transition group, which runs before the permission checks. That keeps the order only
   * while no pair it refuses has a permission check in front of it.
   */
  test("no allowed pair that reopens a deal has a permission check before the refusal", () => {
    const inFlight = (status: FinanceApplicationStatus) => IN_FLIGHT_FINANCE_STATUSES.includes(status);
    const reopening = Object.entries(VALID_STATUS_TRANSITIONS).flatMap(([from, targets]) =>
      targets.filter((to) => !inFlight(from as FinanceApplicationStatus) && inFlight(to)).map((to) => `${from}->${to}`),
    );
    // UNDER_REVIEW and REJECTED need the review permission and APPROVED the approval permission; PENDING_DOCS neither.
    expect(reopening).toEqual(["REJECTED->PENDING_DOCS"]);
  });

  test("an allowed transition yields nothing", async () => {
    const d = await financedDeal("allowed");
    expect(await entries(d, "transition", { status: "UNDER_REVIEW" })).toEqual([]);
  });
});

describe("rejection refusals", () => {
  test("a cash deal is not rejected", async () => {
    const d = await cashDeal("s1206rejectcash");
    await expectFirst(d, d.s.owner, "REJECTED", "rejection", "CASH_DEAL_CANNOT_BE_REJECTED", CASH_REJECT);
  });

  test("a waiting deposit request", async () => {
    const d = await financedDeal("request");
    await addPendingDepositRequest(d);
    await expectFirst(d, d.owner, "REJECTED", "rejection", "DEPOSIT_REQUEST_WAITING", PENDING_REQUEST);
  });

  test("two faults: the cash refusal is first and the requests are not read", async () => {
    const d = await cashDeal("s1206rejecttwo");
    await addPendingDepositRequest(d);
    expect(await codes(d, "rejection")).toEqual(["CASH_DEAL_CANNOT_BE_REJECTED", "DEPOSIT_REQUEST_WAITING"]);
    const guard = vi.spyOn(depositGuards, "assertNoPendingDepositRequest");
    try {
      expect(await thrownBy(setStatus(d, d.s.owner, "REJECTED"))).toEqual(CASH_REJECT);
      expect(guard).not.toHaveBeenCalled();
    } finally {
      guard.mockRestore();
    }
  });

  test("a refused transition is told before the rejection refusals, which are not read", async () => {
    const d = await financedDeal("rejectapproved");
    await patch(d, { status: "APPROVED" });
    await addPendingDepositRequest(d);
    const guard = vi.spyOn(depositGuards, "assertNoPendingDepositRequest");
    try {
      expect(await thrownBy(setStatus(d, d.owner, "REJECTED"))).toEqual(transitionText("APPROVED", "REJECTED"));
      expect(guard).not.toHaveBeenCalled();
    } finally {
      guard.mockRestore();
    }
  });
});

describe("a car whose commitment is unclear", () => {
  const UNCLEAR =
    "This vehicle has conflicting commitment records and cannot be acted on until they are resolved. Please contact support.";
  const holds = (d: Deal) =>
    d.t.run(async (ctx) => ({
      deposits: await ctx.db.query("deposits").collect(),
      depositHolds: await ctx.db.query("depositVehicleHolds").collect(),
      reservations: await ctx.db.query("vehicleReservations").collect(),
      roots: await ctx.db.query("commitmentRoots").collect(),
      vehicles: await ctx.db.query("vehicles").collect(),
    }));
  const cases = (["first", "second"] as const).flatMap((car) => [0, 1, 2].map((count) => ({ car, count })));

  test.each(cases)("the $car car with $count open roots", async ({ car, count }) => {
    const d = await financedDeal(`roots${car}${count}`);
    await addQuoteVehicle(d);
    await setOpenRoots(d, car, count);
    const expected = count === 2 ? [{ code: "VEHICLE_COMMITMENT_AMBIGUOUS", data: UNCLEAR }] : [];
    expect(await entries(d, "rejection")).toEqual(expected);
    const before = { ...(await written(d)), ...(await holds(d)) };
    expect(await thrownBy(setStatus(d, d.owner, "REJECTED"))).toEqual(count === 2 ? UNCLEAR : "ACCEPTED");
    if (count === 2) expect({ ...(await written(d)), ...(await holds(d)) }).toEqual(before);
    else expect((await row(d)).status).toBe("REJECTED");
  });

  test("it is the last rejection refusal, after a waiting deposit request", async () => {
    const d = await financedDeal("rootsrequest");
    await setOpenRoots(d, "first", 2);
    await addPendingDepositRequest(d);
    expect(await codes(d, "rejection")).toEqual(["DEPOSIT_REQUEST_WAITING", "VEHICLE_COMMITMENT_AMBIGUOUS"]);
    expect(await thrownBy(setStatus(d, d.owner, "REJECTED"))).toEqual(PENDING_REQUEST);
  });

  test("a missing quote adds nothing", async () => {
    const d = await financedDeal("rootsnoquote");
    await setOpenRoots(d, "first", 2);
    await d.t.run((ctx) => ctx.db.delete(d.quoteId));
    expect(await codes(d, "rejection")).toEqual([]);
  });
});

describe("approval refusals", () => {
  const underReview = async (tag: string) => {
    const d = await financedDeal(tag);
    await setStatus(d, d.owner, "UNDER_REVIEW");
    return d;
  };

  test("one's own deal", async () => {
    const d = await underReview("own");
    await expectFirst(d, d.owner, "APPROVED", "approval", "OWN_APPLICATION", OWN_DEAL);
    expect(await codes(d, "approval", { actor: d.approver })).toEqual([]);
  });

  test("a deleted vehicle", async () => {
    const d = await underReview("deletedcar");
    await patchVehicle(d, { isDeleted: true });
    await expectFirst(d, d.approver, "APPROVED", "approval", "VEHICLE_MISSING_OR_DELETED", VEHICLE_DELETED);
  });

  test("a missing vehicle", async () => {
    const d = await underReview("nocar");
    await deleteVehicle(d);
    await expectFirst(d, d.approver, "APPROVED", "approval", "VEHICLE_MISSING_OR_DELETED", VEHICLE_NOT_FOUND);
  });

  test("required documents", async () => {
    const d = await underReview("documents");
    await requireSalaryLetter(d);
    await expectFirst(d, d.approver, "APPROVED", "approval", "REQUIRED_DOCUMENTS_INCOMPLETE", DOCUMENTS);
  });

  test("every fault is listed in order, and the command throws the first without reading the later ones", async () => {
    const d = await underReview("allfaults");
    await deleteVehicle(d);
    await requireSalaryLetter(d);
    expect(await codes(d, "approval", { actor: d.owner })).toEqual([
      "OWN_APPLICATION", "VEHICLE_MISSING_OR_DELETED", "REQUIRED_DOCUMENTS_INCOMPLETE",
    ]);
    const documents = vi.spyOn(activeDocuments, "readActiveApplicationDocuments");
    try {
      expect(await thrownBy(setStatus(d, d.approver, "APPROVED"))).toEqual(VEHICLE_NOT_FOUND);
      expect(await thrownBy(setStatus(d, d.owner, "APPROVED"))).toEqual(OWN_DEAL);
      expect(documents).not.toHaveBeenCalled();
    } finally {
      documents.mockRestore();
    }
  });

  test("a missing quote is evidence that cannot be read: thrown, and only after the own-deal rule", async () => {
    const d = await underReview("noquote");
    await d.t.run((ctx) => ctx.db.delete(d.quoteId));
    const before = await written(d);
    expect(await thrownBy(setStatus(d, d.owner, "APPROVED"))).toEqual(OWN_DEAL);
    expect(await thrownBy(setStatus(d, d.approver, "APPROVED"))).toEqual("Application quote not found.");
    await expect(entries(d, "approval", { actor: d.approver })).rejects.toMatchObject({
      data: "Application quote not found.",
    });
    expect(await written(d)).toEqual(before);
  });
});

describe("permissions stay between the groups", () => {
  test("without review, a rejection is refused for the permission before the rejection refusals", async () => {
    const d = await cashDeal("s1206permreject");
    await addPendingDepositRequest(d);
    const before = await written(d);
    // The cash fixture's salesperson holds no view permission on applications, so give the approver exactly that.
    await d.t.run((ctx) => ctx.db.patch(d.s.approver.roleId, { permissions: ["view:finance_applications"] }));
    await expect(setStatus(d, d.s.approver, "REJECTED")).rejects.toThrow(FORBIDDEN);
    expect(await written(d)).toEqual(before);
  });

  test("without approve, an approval is refused for the permission before the approval refusals", async () => {
    const d = await financedDeal("permapprove");
    await setStatus(d, d.owner, "UNDER_REVIEW");
    await patch(d, { salespersonId: d.s.actors.viewer.userId });
    await deleteVehicle(d);
    const before = await written(d);
    await expect(setStatus(d, d.s.actors.viewer, "APPROVED")).rejects.toThrow(FORBIDDEN);
    expect(await written(d)).toEqual(before);
  });

  test("a refused transition is told before the permission is asked", async () => {
    const d = await financedDeal("permtransition");
    expect(await thrownBy(setStatus(d, d.s.actors.viewer, "APPROVED"))).toEqual(
      transitionText("PENDING_DOCS", "APPROVED"),
    );
  });
});

describe("the permission each status asks for, through the public mutation", () => {
  async function refusedFor(d: Deal, actor: Actor, status: Target, permission: string) {
    const before = await written(d);
    expect(await thrownBy(setStatus(d, actor, status))).toEqual(lacks(permission));
    expect(await written(d)).toEqual(before);
  }

  test.each(["UNDER_REVIEW", "REJECTED"] as const)("%s needs the review permission", async (status) => {
    const d = await financedDeal(`need_${status}`);
    await refusedFor(d, d.s.actors.viewer, status, "review:finance_application");
  });

  test("APPROVED needs the approval permission, which the review permission does not give", async () => {
    const d = await financedDeal("need_approve");
    await setStatus(d, d.owner, "UNDER_REVIEW");
    await refusedFor(d, d.s.actors.reviewer, "APPROVED", "approve:finance_application");
  });

  /**
   * PENDING_DOCS is also the reopening target. A permission added here would run after the reopen refusal, which sits in
   * the transition group, so adding one means deciding where that check goes.
   */
  test("sending back from review asks only for the view permission", async () => {
    const d = await financedDeal("sendback");
    await setStatus(d, d.owner, "UNDER_REVIEW");
    await setStatus(d, d.s.actors.viewer, "PENDING_DOCS");
    expect((await row(d)).status).toBe("PENDING_DOCS");
  });
});

/** Runs the command itself over a `db` that counts how often one document is read. */
async function readsOf(d: Deal, actor: Actor, id: Id<"quotes">, status: Target) {
  return await actor.as.run(async (ctx) => {
    let reads = 0;
    const db = new Proxy(ctx.db, {
      get(target, property) {
        const member: unknown = Reflect.get(target, property);
        if (typeof member !== "function") return member;
        return (...args: unknown[]) => {
          if (property === "get" && args.includes(id)) reads += 1;
          return Reflect.apply(member, target, args);
        };
      },
    });
    const counted = { ...ctx, db } as unknown as MutationCtx;
    const app = (await ctx.db.get(d.applicationId))!;
    const allow = async () => {};
    await executeUpdateStatus(
      counted, { orgId: d.orgId, applicationId: d.applicationId, status }, app,
      await requireTenantAuth(ctx, d.orgId), allow, allow, async () => {},
    );
    return reads;
  });
}

describe("own deal", () => {
  const audits = async (d: Deal) =>
    (await written(d)).audit.filter((a) => a.action === "APPROVE_OWN_CASH_APPLICATION");

  test("a salesperson who is not the owner is refused", async () => {
    const d = await financedDeal("ownsales");
    await setStatus(d, d.owner, "UNDER_REVIEW");
    await patch(d, { salespersonId: d.s.actors.manager.userId });
    await expectFirst(d, d.s.actors.manager, "APPROVED", "approval", "OWN_APPLICATION", OWN_DEAL);
  });

  test("the system owner is refused on a financed deal", async () => {
    const d = await financedDeal("ownfinanced");
    await setStatus(d, d.owner, "UNDER_REVIEW");
    await expectFirst(d, d.owner, "APPROVED", "approval", "OWN_APPLICATION", OWN_DEAL);
  });

  test("an impersonated owner is refused on a cash deal", async () => {
    const d = await cashDeal("s1206ownimp");
    await patch(d, { salespersonId: d.s.owner.userId });
    await impersonate(d, d.s.owner);
    await expectFirst(d, d.s.owner, "APPROVED", "approval", "OWN_APPLICATION", OWN_DEAL);
  });

  test("the system owner approves his own cash deal, recorded on the row and in the audit log", async () => {
    const d = await cashDeal("s1206owncash");
    await patch(d, { salespersonId: d.s.owner.userId });
    expect(await entries(d, "approval", { actor: d.s.owner })).toEqual([]);
    await setStatus(d, d.s.owner, "APPROVED");
    expect(await row(d)).toMatchObject({ status: "APPROVED", approvedBy: d.s.owner.userId, approvedAsOwnerSelf: true });
    expect(await audits(d)).toHaveLength(1);
  });

  test("a legacy cash deal with no recorded mode: the owner's approval reads the quote three times", async () => {
    const d = await cashDeal("s1206ownlegacy");
    await patch(d, { salespersonId: d.s.owner.userId, quoteModeAtSubmission: undefined });
    await d.t.run((ctx) => ctx.db.patch(d.quoteId, { mode: "CASH" }));
    // The own-deal rule, the quote itself and the document rules; what the command read before the refusals moved.
    expect(await readsOf(d, d.s.owner, d.quoteId, "APPROVED")).toBe(3);
    expect(await row(d)).toMatchObject({ status: "APPROVED", approvedAsOwnerSelf: true });
    expect(await audits(d)).toHaveLength(1);
  });
});

describe("a plain error inside a guard is not a refusal", () => {
  async function propagates(d: Deal, actor: Actor, status: Target, group: Group, spy: ReturnType<typeof vi.spyOn>) {
    const before = await written(d);
    try {
      await expect(setStatus(d, actor, status)).rejects.toThrow("index unavailable");
      await expect(entries(d, group, { actor })).rejects.toThrow("index unavailable");
    } finally {
      spy.mockRestore();
    }
    expect(await written(d)).toEqual(before);
  }

  test("on rejection", async () => {
    const d = await financedDeal("plainreject");
    const spy = vi.spyOn(depositGuards, "assertNoPendingDepositRequest").mockRejectedValue(new Error("index unavailable"));
    await propagates(d, d.owner, "REJECTED", "rejection", spy);
  });

  test("on approval", async () => {
    const d = await financedDeal("plainapprove");
    await setStatus(d, d.owner, "UNDER_REVIEW");
    await requireSalaryLetter(d);
    const spy = vi.spyOn(activeDocuments, "readActiveApplicationDocuments")
      .mockRejectedValue(new Error("index unavailable"));
    await propagates(d, d.approver, "APPROVED", "approval", spy);
  });
});

describe("accepted changes", () => {
  test("review, send back, send, review again and approve", async () => {
    const d = await financedDeal("accepted");
    for (const [actor, status] of [
      [d.owner, "UNDER_REVIEW"], [d.owner, "PENDING_DOCS"], [d.owner, "UNDER_REVIEW"], [d.approver, "APPROVED"],
    ] as const) {
      await setStatus(d, actor, status);
      expect((await row(d)).status).toBe(status);
    }
    expect((await row(d)).approvedAsOwnerSelf).toBeUndefined();
  });

  test("send a draft", async () => {
    const d = await financedDeal("acceptedsend");
    await patch(d, { status: "DRAFT" });
    await setStatus(d, d.s.actors.viewer, "PENDING_DOCS");
    expect((await row(d)).status).toBe("PENDING_DOCS");
  });

  test("reject", async () => {
    const d = await financedDeal("acceptedreject");
    expect(await entries(d, "rejection")).toEqual([]);
    await setStatus(d, d.owner, "REJECTED");
    expect((await row(d)).status).toBe("REJECTED");
  });
});
