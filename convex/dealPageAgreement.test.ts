/**
 * SCRUM-1206 delivery step 3.2: `dealPage.decision` offers send, start review, approve and reject if and only if
 * `applications.updateStatus` would accept them from the same person. ADR
 * `docs/adr/2026-12-22-scrum1206-server-decides-the-deal-step.md`.
 * Evidence boundary: convex-test only, not the Convex runtime and not production data.
 */
import { describe, expect, test, vi } from "vitest";
import { addActor, addDepositRequest, addQuoteVehicle, appOf, dealBuilders, decide, patch, setOpenRoots, type Actor, type Deal } from "../test-utils/dealPageDecisionFixture";
import { newApplication } from "../test-utils/financedDealFixture";
import { registerConvexModules, seedDealership, unapprovedManualApplication } from "../test-utils/manualFinanceHarness";
import { api } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import * as activeDocuments from "./utils/activeApplicationDocuments";
import * as depositGuards from "./utils/depositRequestGuards";
import { creditDecisionForStatus } from "./utils/financingEconomics";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULES = import.meta.glob("./**/*.ts");
registerConvexModules(MODULES);
const { seed, dealOf, cashDealBeforeApproval } = dealBuilders(MODULES);

type Status = Doc<"financeApplications">["status"];
const STATUSES: Status[] = ["DRAFT", "PENDING_DOCS", "UNDER_REVIEW", "APPROVED", "REJECTED", "CLOSED", "CANCELLED"];

/** Each shape is made by the real commands and stops at PENDING_DOCS. Its creator, a system owner, is its salesperson. */
const SHAPES = {
  cash: async (tag: string): Promise<Deal> => (await cashDealBeforeApproval(tag, "PENDING_DOCS")).deal,
  configured: async (tag: string): Promise<Deal> => {
    const s = await seed(tag);
    const { applicationId } = await newApplication(s);
    return dealOf(s, applicationId);
  },
  manual: async (tag: string): Promise<Deal> => {
    const s = await seedDealership(tag);
    const applicationId = await unapprovedManualApplication(s);
    return { t: s.t as unknown as Deal["t"], orgId: s.orgId, applicationId, owner: s.owner.as as unknown as Actor };
  },
};
type Shape = keyof typeof SHAPES;
const SHAPE_NAMES = Object.keys(SHAPES) as Shape[];

/** No command records some of these statuses on demand, so the row and its mirrored credit decision are written. */
const moveTo = (d: Deal, status: Status) => patch(d, { status, creditDecision: creditDecisionForStatus(status) });

async function dealIn(shape: Shape, status: Status, tag: string) {
  const d = await SHAPES[shape](`${tag}${shape}${status}`.replace(/[^a-z]/gi, ""));
  await moveTo(d, status);
  return d;
}

const VIEW = ["view:sales", "view:finance_applications"];
const REVIEW = "review:finance_application";
const APPROVE = "approve:finance_application";
const EVERY_STEP = [...VIEW, REVIEW, APPROVE];

async function impersonateOwner(d: Deal) {
  await d.t.run(async (ctx) => {
    const { salespersonId } = (await ctx.db.get(d.applicationId))!;
    const membership = (await ctx.db.query("memberships").collect()).find(
      (m) => m.orgId === d.orgId && m.userId === salespersonId,
    )!;
    const grantId = await ctx.db.insert("impersonationGrants", {
      actorUserId: salespersonId, targetUserId: salespersonId, orgId: d.orgId, membershipId: membership._id,
      reason: "SCRUM-1206 regression", grantedAt: Date.now(), expiresAt: Date.now() + 60_000,
    });
    await ctx.db.patch(membership._id, { impersonationGrantId: grantId });
  });
}

const person = (permissions: string[]) => async (d: Deal) => (await addActor(d.t, d.orgId, permissions)).as;

const ACTORS: Record<string, (d: Deal) => Promise<Actor>> = {
  "a permitted person": person(EVERY_STEP),
  "a reviewer": person([...VIEW, REVIEW]),
  "an approver": person([...VIEW, APPROVE]),
  "a person without the permission": person(VIEW),
  "a person with view:sales only": person(["view:sales"]),
  "the permissions without the applications view": person(["view:sales", REVIEW, APPROVE]),
  "the deal's salesperson": async (d) => {
    const actor = await addActor(d.t, d.orgId, EVERY_STEP);
    await patch(d, { salespersonId: actor.userId });
    return actor.as;
  },
  "the system owner on their own deal": async (d) => d.owner,
  "an impersonated owner": async (d) => {
    await impersonateOwner(d);
    return d.owner;
  },
};

/** The command's answer, with the row put back so that the next command meets the same deal. */
async function accepts(d: Deal, as: Actor, status: "PENDING_DOCS" | "UNDER_REVIEW" | "APPROVED" | "REJECTED") {
  const before = await appOf(d);
  try {
    await as.mutation(api.applications.updateStatus, { orgId: d.orgId, applicationId: d.applicationId, status });
  } catch (error) {
    return (error as { data?: unknown }).data ?? "NO_DATA";
  }
  const { _id, _creationTime, ...row } = before;
  await d.t.run((ctx) => ctx.db.replace(d.applicationId, row));
  return "ACCEPTED";
}

/** What the command accepts, in the page's words. Sending back from review is deliberately not one of them. */
async function acceptedActions(d: Deal, as: Actor) {
  const { status } = await appOf(d);
  const commands = [
    ["SEND", "PENDING_DOCS"], ["START_REVIEW", "UNDER_REVIEW"], ["APPROVE", "APPROVED"], ["REJECT", "REJECTED"],
  ] as const;
  const accepted: string[] = [];
  for (const [action, target] of commands) {
    if (action === "SEND" && status === "UNDER_REVIEW") continue;
    if ((await accepts(d, as, target)) === "ACCEPTED") accepted.push(action);
  }
  return accepted.sort(byName);
}

const byName = (a: string, b: string) => a.localeCompare(b);

/** The status-change actions the page offers. The handover has its own parity suite. */
async function offeredActions(d: Deal, as: Actor) {
  const answer = (await decide(d, as))!;
  const now = answer.now.kind === "DO" && answer.now.action !== "HAND_OVER" ? [answer.now.action] : [];
  return [...now, ...answer.also].sort(byName);
}

describe.each(SHAPE_NAMES)("a %s deal offers exactly what the command accepts", (shape) => {
  test.each(STATUSES)("in %s", async (status) => {
    for (const [name, asActor] of Object.entries(ACTORS)) {
      const d = await dealIn(shape, status, name);
      const as = await asActor(d);
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const offered = await offeredActions(d, as);
      expect(logged, name).not.toHaveBeenCalled();
      logged.mockRestore();
      expect({ name, offered }).toEqual({ name, offered: await acceptedActions(d, as) });
    }
  }, 60_000);

  test("another organisation gets nothing and may do nothing", async () => {
    const d = await dealIn(shape, "UNDER_REVIEW", "outsider");
    const otherOrgId = await d.t.run((ctx) => ctx.db.insert("organizations", { name: "Other", createdAt: Date.now() }));
    const outsider = await addActor(d.t, otherOrgId, EVERY_STEP);
    await expect(decide(d, outsider.as)).rejects.toThrow(/not a member/);
    expect(await acceptedActions(d, outsider.as)).toEqual([]);
    expect(await decide({ ...d, orgId: otherOrgId }, outsider.as)).toBeNull();
  });
});

const answerFor = async (d: Deal, permissions: string[]) => (await decide(d, await person(permissions)(d)))!;
const step = async (d: Deal, permissions: string[]) => {
  const { now, blockers, also } = await answerFor(d, permissions);
  return { now, blockers, also };
};

describe("what each step says", () => {
  const financier = (shape: Shape) => (shape === "cash" ? "APPROVER" : "FINANCE_COMPANY");

  test.each(SHAPE_NAMES)("sending a %s draft", async (shape) => {
    const d = await dealIn(shape, "DRAFT", "send");
    expect(await step(d, VIEW)).toEqual({ now: { kind: "DO", action: "SEND" }, blockers: [], also: [] });
    expect(await step(d, ["view:sales"])).toEqual(
      { now: { kind: "WAIT", action: "SEND", waitingOn: "SALES", since: null }, blockers: [], also: [] });
  });

  test.each(SHAPE_NAMES)("starting the review of a %s deal", async (shape) => {
    const d = await dealIn(shape, "PENDING_DOCS", "review");
    const also = shape === "cash" ? [] : ["REJECT"];
    expect(await step(d, [...VIEW, REVIEW])).toEqual({ now: { kind: "DO", action: "START_REVIEW" }, blockers: [], also });
    expect(await step(d, VIEW)).toEqual(
      { now: { kind: "WAIT", action: "START_REVIEW", waitingOn: "REVIEWER", since: null }, blockers: [], also: [] });
  });

  test.each(SHAPE_NAMES)("approving a %s deal", async (shape) => {
    const d = await dealIn(shape, "UNDER_REVIEW", "approve");
    const decided = shape === "cash" ? {} : { waitingOn: "FINANCE_COMPANY" };
    expect(await step(d, [...VIEW, APPROVE])).toEqual(
      { now: { kind: "DO", action: "APPROVE", ...decided }, blockers: [], also: [] });
    const waiting = { kind: "WAIT", action: "APPROVE", waitingOn: financier(shape), since: null };
    expect(await step(d, VIEW)).toEqual({ now: waiting, blockers: [], also: [] });
    // A reviewer may not approve, and may still refuse the deal where a lender decides it.
    expect(await step(d, [...VIEW, REVIEW])).toEqual(
      { now: waiting, blockers: [], also: shape === "cash" ? [] : ["REJECT"] });
  });
});

const requireSalaryLetter = (d: Deal) =>
  d.t.run((ctx) =>
    ctx.db.insert("companyDocumentRules", { orgId: d.orgId, documentName: "Salary letter", isRequired: true }),
  );
const vehicleOf = async (d: Deal) => (await appOf(d)).vehicleId;
const deleteVehicle = async (d: Deal) => {
  const id = await vehicleOf(d);
  await d.t.run((ctx) => ctx.db.patch(id, { isDeleted: true }));
};
const dropVehicle = async (d: Deal) => {
  const id = await vehicleOf(d);
  await d.t.run((ctx) => ctx.db.delete(id));
};
const dropQuote = async (d: Deal) => {
  const { quoteId } = await appOf(d);
  await d.t.run((ctx) => ctx.db.delete(quoteId));
};

describe("what blocks an approval", () => {
  const APPROVER = [...VIEW, APPROVE];
  const blocked = (code: string, waitingOn: string) => ({
    now: { kind: "WAIT", action: "APPROVE", waitingOn, since: null }, blockers: [code], also: [],
  });
  const underReview = (tag: string) => dealIn("configured", "UNDER_REVIEW", tag);

  test("required documents wait on the customer", async () => {
    const d = await underReview("documents");
    await requireSalaryLetter(d);
    expect(await step(d, APPROVER)).toEqual(blocked("REQUIRED_DOCUMENTS_INCOMPLETE", "CUSTOMER"));
    expect(await accepts(d, await person(APPROVER)(d), "APPROVED")).toEqual(expect.stringContaining("Salary letter"));
  });

  test.each([["deleted", deleteVehicle, "VEHICLE_DELETED"], ["missing", dropVehicle, "VEHICLE_NOT_FOUND"]] as const)(
    "a %s vehicle waits on sales",
    async (name, break_, commandCode) => {
      const d = await underReview(`car${name}`);
      await break_(d);
      expect(await step(d, APPROVER)).toEqual(blocked("VEHICLE_MISSING_OR_DELETED", "SALES"));
      expect(await accepts(d, await person(APPROVER)(d), "APPROVED")).toMatchObject({ code: commandCode });
    },
  );

  test("one's own deal waits on an approver, and every fault is named in the command's order", async () => {
    const d = await underReview("own");
    await requireSalaryLetter(d);
    const actor = await addActor(d.t, d.orgId, APPROVER);
    await patch(d, { salespersonId: actor.userId });
    const answer = (await decide(d, actor.as))!;
    expect(answer.now).toEqual({ kind: "WAIT", action: "APPROVE", waitingOn: "APPROVER", since: null });
    expect(answer.blockers).toEqual(["OWN_APPLICATION", "REQUIRED_DOCUMENTS_INCOMPLETE"]);
    expect(await accepts(d, actor.as, "APPROVED")).toBe("You cannot approve your own application");
  });

  test("a missing quote cannot be checked, and is logged", async () => {
    const d = await underReview("noquote");
    await dropQuote(d);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await step(d, APPROVER)).toEqual({ now: { kind: "UNKNOWN", action: "APPROVE" }, blockers: [], also: [] });
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
    expect(await accepts(d, await person(APPROVER)(d), "APPROVED")).toBe("Application quote not found.");
  });
});

describe("the rejection beside the step", () => {
  const BOTH = [...VIEW, REVIEW];

  test.each(["PENDING_DOCS", "UNDER_REVIEW"] as const)("a waiting deposit request leaves it out in %s", async (status) => {
    const d = await dealIn("configured", status, "request");
    const before = await step(d, EVERY_STEP);
    await addDepositRequest(d);
    expect(before.also).toEqual(["REJECT"]);
    expect(await step(d, EVERY_STEP)).toEqual({ ...before, also: [] });
  });

  test.each(["first", "second"] as const)("an unclear commitment on the %s car leaves it out", async (car) => {
    const d = await dealIn("configured", "UNDER_REVIEW", `unclear${car}`);
    await addQuoteVehicle(d);
    const before = await step(d, EVERY_STEP);
    await setOpenRoots(d, car, 2);
    expect(before.also).toEqual(["REJECT"]);
    expect(await step(d, EVERY_STEP)).toEqual({ ...before, also: [] });
    expect(await accepts(d, await person(EVERY_STEP)(d), "REJECTED")).toEqual(
      expect.stringContaining("conflicting commitment records"));
  });

  test("evidence that cannot be read leaves it out, logs, and does not change the step", async () => {
    const d = await dealIn("configured", "PENDING_DOCS", "unreadable");
    const broken = vi.spyOn(depositGuards, "assertNoPendingDepositRequest")
      .mockRejectedValue(new Error("index unavailable"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      expect(await step(d, BOTH)).toEqual({ now: { kind: "DO", action: "START_REVIEW" }, blockers: [], also: [] });
      expect(logged).toHaveBeenCalled();
    } finally {
      broken.mockRestore();
      logged.mockRestore();
    }
  });
});

describe("when the step is not answered", () => {
  test.each(["PENDING_DOCS", "UNDER_REVIEW"] as const)(
    "a financed deal in %s whose rail says the credit decision is taken",
    async (status) => {
      const d = await dealIn("configured", status, "disagrees");
      await patch(d, { creditDecision: "APPROVED" });
      expect(await step(d, EVERY_STEP)).toEqual({ now: { kind: "NOT_COVERED" }, blockers: [], also: [] });
    },
  );

  test("a stopped deal", async () => {
    const d = await dealIn("configured", "UNDER_REVIEW", "stopped");
    await patch(d, { creditDecision: "CANCELLED" });
    const answer = (await decide(d))!;
    expect(answer.mode).toBe("STOPPED");
    expect({ now: answer.now, also: answer.also }).toEqual({ now: { kind: "NOT_COVERED" }, also: [] });
  });
});

describe("a person with view:sales only", () => {
  const HIDDEN: [string, (d: Deal) => Promise<unknown>][] = [
    ["a waiting deposit request", addDepositRequest],
    ["missing documents", requireSalaryLetter],
    ["a deleted vehicle", deleteVehicle],
    ["a missing vehicle", dropVehicle],
    ["a missing quote", dropQuote],
  ];

  test.each(HIDDEN)("is told the same with and without %s", async (fact, hide) => {
    for (const status of ["DRAFT", "PENDING_DOCS", "UNDER_REVIEW"] as const) {
      const d = await dealIn("configured", status, `hidden${fact}`);
      const clear = await step(d, ["view:sales"]);
      await hide(d);
      const documents = vi.spyOn(activeDocuments, "readActiveApplicationDocuments");
      const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(await step(d, ["view:sales"])).toEqual(clear);
      // Once for the rail, which every caller reads, and never again for a check.
      expect(documents).toHaveBeenCalledTimes(1);
      expect(logged).not.toHaveBeenCalled();
      documents.mockRestore();
      logged.mockRestore();
    }
  });
});
