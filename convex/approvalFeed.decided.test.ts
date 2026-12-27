/**
 * SCRUM-1207 approvals page: the decided requests. ADR: docs/adr/2026-12-23-scrum1207-approval-feed.md,
 * "Amendment 2026-12-24: decided requests".
 */
import { describe, expect, test, vi } from "vitest";
import {
  add, DECIDER, KINDS, nowhere, PLAIN, seedDealership, testBackend, type Actor, type Kind, type Row, type World,
} from "../test-utils/approvalFeedFixture";
import { api } from "./_generated/api";
import type { Id, TableNames } from "./_generated/dataModel";
import { ALL_PERMISSIONS, PERMISSIONS as P } from "./utils/permissions";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }), check: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));
/** An amount of 666 minor units cannot be shown, to make one item's details fail. */
vi.mock("./utils/money", async (importOriginal) => {
  const real = await importOriginal<typeof import("./utils/money")>();
  return {
    ...real,
    fromMinorUnits: (minor: number, currency: string) => {
      if (minor === 666) throw new Error("unreadable amount");
      return real.fromMinorUnits(minor, currency);
    },
  };
});

// The first test pays the module import, and the paging tests insert hundreds of rows.
vi.setConfig({ testTimeout: 30_000 });

const MODULES = import.meta.glob("./**/*.*s");
const seed = (tag = "a", t = testBackend(MODULES)) => seedDealership(tag, t);

type Answer = { by: Id<"users">; at?: number; refused?: boolean; note?: string };
const status = (a: Answer) => (a.refused ? "REJECTED" : "APPROVED");

/** What each approve or reject mutation writes on the row. */
const ANSWER: Record<Kind, (a: Required<Answer> & { askedBy: Id<"users">; asked: number }) => Record<string, unknown>> = {
  PROFIT: (a) => ({ status: status(a), approvedBy: a.by, respondedAt: a.at, notes: a.note }),
  DEPOSIT: (a) => ({ status: a.refused ? "REJECTED" : "CONFIRMED", resolvedBy: a.by, resolvedAt: a.at, resolutionReason: a.note }),
  VEHICLE_EDIT: (a) => ({ status: status(a), resolvedBy: a.by, resolvedAt: a.at }),
  VEHICLE_STATUS: (a) => ({ status: status(a), resolvedBy: a.by, resolvedAt: a.at }),
  REFUND: (a) => ({ status: status(a), decidedBy: a.by, decidedAt: a.at, decisionNotes: a.note }),
  COLLECTION: (a) => ({ status: status(a), decidedBy: a.by, decidedAt: a.at, decisionNotes: a.note }),
  CASH_BALANCE: (a) => ({ status: status(a), decidedBy: a.by, decidedAt: a.at, decisionNotes: a.note }),
  NO_COSTS: (a) => ({
    cashNoCostCloseout: { version: 3, declaredBy: a.askedBy, declaredAt: a.asked, confirmation: { by: a.by, at: a.at } },
  }),
  CASH_DRAWER: (a) => ({ status: status(a), reviewedBy: a.by, reviewedAt: a.at, notes: a.note }),
  MANUAL_JOURNAL: (a) => ({
    status: a.refused ? "REJECTED" : "POSTED", reviewedBy: a.by, decidedAt: a.at,
    ...(a.refused ? { rejectionReason: a.note } : {}),
  }),
  PAYROLL: (a) => ({ status: "APPROVED", approvedBy: a.by, approvedAt: a.at, approvedNetMinor: 1_800_000 }),
};
/** The kinds whose row keeps a note of the decider apart from the request's own words. */
const NOTED: Kind[] = ["PROFIT", "DEPOSIT", "REFUND", "COLLECTION", "CASH_BALANCE"];
const REFUSABLE = KINDS.filter((kind) => kind !== "NO_COSTS" && kind !== "PAYROLL");

const patch = (w: World, id: unknown, fields: Record<string, unknown>) =>
  w.t.run((ctx) => ctx.db.patch(id as Id<TableNames>, fields as never));

/** One decided row. `asked` is the time it was asked, `at` the time it was answered. */
async function decide(w: World, kind: Kind, answer: Partial<Answer> & { asked?: number; askedBy?: Id<"users"> } = {}) {
  const id = (await add(w, kind, { at: answer.asked, by: answer.askedBy })) as string;
  const full = {
    by: answer.by ?? w.owner.userId, at: answer.at ?? 5_000, refused: answer.refused === true,
    // The drawer row has one note; the reviewer keeps the cashier's when he writes none.
    note: answer.note ?? (kind === "CASH_DRAWER" ? "ten short" : "ok"),
    askedBy: answer.askedBy ?? w.asker.userId, asked: answer.asked ?? 1_000,
  };
  await patch(w, id, ANSWER[kind](full));
  return id;
}

type Page = { before?: number; limit?: number };
const decided = (w: World, as: Actor = w.owner, page: Page = {}) =>
  as.as.query(api.approvalFeed.decided, { orgId: w.orgId, ...page });

/** Every page from the newest, following `olderThan`. */
async function walk(w: World, limit?: number) {
  const pages: Awaited<ReturnType<typeof decided>>[] = [];
  let before: number | undefined;
  do {
    const page = await decided(w, w.owner, { before, limit });
    if (page.olderThan !== null && before !== undefined) expect(page.olderThan).toBeLessThan(before);
    pages.push(page);
    before = page.olderThan ?? undefined;
  } while (before !== undefined && pages.length < 100);
  return { pages, items: pages.flatMap((page) => page.items) };
}

/** A car saved by a person allowed to: one mutation writes both times. */
async function directSaves(w: World, howMany: number, at: (n: number) => number) {
  await w.t.run(async (ctx) => {
    for (let n = 0; n < howMany; n++) {
      await ctx.db.insert("vehicleEdits", {
        orgId: w.orgId, vehicleId: w.vehicleId, requestedBy: w.owner.userId, resolvedBy: w.owner.userId, type: "UPDATE",
        payload: { mileage: n }, createdAt: at(n), resolvedAt: at(n), status: "APPROVED",
      });
    }
  });
}

describe("who sees which decision", () => {
  test.each(KINDS)("%s: the holder of its deciding permission sees the answer, without what waiting keeps", async (kind) => {
    const w = await seed();
    const decider = await w.actor("Decider", [DECIDER[kind]]);
    await decide(w, kind, { by: decider.userId });
    const answer = await decided(w, decider);
    expect(answer.unreadKinds).toEqual([]);
    expect(answer.olderThan).toBeNull();
    const item = answer.items.find((i) => i.kind === kind)!;
    expect(item).toMatchObject({
      askedAt: 1_000, askedByName: "Asker", decidedAt: 5_000, decidedByName: "Decider", outcome: "APPROVED",
    });
    const { approvalBlocked: _blocked, declarationVersion: _version, ...shows } = PLAIN[kind].shows;
    expect(item).toMatchObject(shows);
    for (const field of PLAIN[kind].absent) expect(item).not.toHaveProperty(field);
    expect(item.withheld).toEqual(PLAIN[kind].withheld);
    expect(item.decisionNote).toBe(NOTED.includes(kind) ? "ok" : undefined);
    expect(item).not.toHaveProperty("waitsForOther");
  });

  test.each(KINDS)("%s: a role without that permission does not see it", async (kind) => {
    const w = await seed();
    await decide(w, kind);
    const other = await w.actor("Other", ALL_PERMISSIONS.filter((p) => p !== DECIDER[kind]));
    expect((await decided(w, other)).items.map((i) => i.kind)).not.toContain(kind);
  });

  test.each(REFUSABLE)("%s: a refusal is shown as refused", async (kind) => {
    const w = await seed();
    await decide(w, kind, { refused: true, note: "no" });
    const [item] = (await decided(w)).items;
    expect(item).toMatchObject({ kind, outcome: "REFUSED", decidedAt: 5_000 });
    expect(item.decisionNote).toBe(NOTED.includes(kind) || kind === "MANUAL_JOURNAL" ? "no" : undefined);
  });

  test("view permissions open what they open", async () => {
    const w = await seed();
    for (const kind of ["PROFIT", "VEHICLE_EDIT", "CASH_DRAWER", "PAYROLL"] as const) await decide(w, kind);
    const by = Object.fromEntries((await decided(w)).items.map((i) => [i.kind, i]));
    expect(by.PROFIT).toMatchObject({ requestedProfit: 200, minimumProfit: 500 });
    expect(by.VEHICLE_EDIT).toMatchObject({ purchaseCost: 9_000 });
    expect(by.CASH_DRAWER).toMatchObject({ expectedCash: 100, countedCash: 90, difference: -10, reason: "ten short" });
    expect(by.CASH_DRAWER).not.toHaveProperty("decisionNote");
    expect(by.PAYROLL).toMatchObject({ subject: "12/2026", amount: 1_800, currency: "JOD" });
    expect(by.PAYROLL).not.toHaveProperty("requestType");
    expect(by.PAYROLL).not.toHaveProperty("reason");
    expect(Object.values(by).every((i) => i.withheld === undefined)).toBe(true);
  });

  test("a payroll run approved again is listed once, with its last approval", async () => {
    const w = await seed();
    const second = await w.actor("Second", [P.MANAGE_PAYROLL]);
    const runId = await decide(w, "PAYROLL");
    await patch(w, runId, { status: "NEEDS_REAPPROVAL" });
    await patch(w, runId, { status: "APPROVED", approvedBy: second.userId, approvedAt: 7_000, approvedNetMinor: 1_750_000 });
    expect((await decided(w)).items).toMatchObject([{ id: runId, decidedAt: 7_000, decidedByName: "Second", amount: 1_750 }]);
  });

  test("a payroll run approved before totals were frozen shows none", async () => {
    const w = await seed();
    const runId = await decide(w, "PAYROLL");
    await patch(w, runId, { approvedNetMinor: undefined });
    const [item] = (await decided(w)).items;
    expect(item).not.toHaveProperty("amount");
    expect(item).not.toHaveProperty("withheld");
  });

  test("an impersonated session is not shown what it may not decide; no accounting plan hides manual entries", async () => {
    const w = await seed();
    for (const kind of ["CASH_BALANCE", "NO_COSTS", "MANUAL_JOURNAL", "PROFIT"] as const) await decide(w, kind);
    const grantId = await w.put("impersonationGrants", { expiresAt: Date.now() + 60_000 } as Row<"impersonationGrants">);
    const support = await w.actor("Support", ALL_PERMISSIONS, {}, { impersonationGrantId: grantId });
    expect((await decided(w, support)).items.map((i) => i.kind)).toEqual(["PROFIT"]);

    await w.t.run(async (ctx) => {
      for (const sub of await ctx.db.query("subscriptions").collect()) await ctx.db.delete(sub._id);
    });
    expect((await decided(w)).items.map((i) => i.kind)).not.toContain("MANUAL_JOURNAL");
  });
});

describe("the answer given, and only an answer", () => {
  test.each([
    ["CASH_BALANCE", { status: "CONSUMED" }],
    ["CASH_BALANCE", { status: "SUPERSEDED" }],
    ["CASH_BALANCE", { status: "CANCELLED", cancelledAt: 9_000 }],
    ["REFUND", { status: "EXECUTED" }],
    ["REFUND", { status: "CANCELLED", cancelledAt: 9_000, cancelledFromStatus: "APPROVED" }],
    ["PAYROLL", { status: "PAID" }],
    ["PAYROLL", { status: "NEEDS_REAPPROVAL" }],
  ] as const)("%s moved on to %o is still shown as approved", async (kind, later) => {
    const w = await seed();
    const id = await decide(w, kind);
    await patch(w, id, later);
    expect((await decided(w)).items).toMatchObject([{ kind, outcome: "APPROVED", decidedAt: 5_000 }]);
  });

  test.each([
    ["REFUND", { status: "CANCELLED", cancelledAt: 9_000, cancelledFromStatus: "PENDING" }],
    ["CASH_BALANCE", { status: "SUPERSEDED" }],
    ["DEPOSIT", { status: "WITHDRAWN", resolvedAt: 9_000 }],
    ["PAYROLL", { status: "CANCELLED" }],
  ] as const)("%s closed without an answer (%o) is not listed", async (kind, closed) => {
    const w = await seed();
    const id = (await add(w, kind)) as string;
    await patch(w, id, closed);
    expect(await decided(w)).toEqual({ items: [], olderThan: null, unreadKinds: [] });
  });

  test("waiting rows are not listed", async () => {
    const w = await seed();
    for (const kind of KINDS) await add(w, kind);
    expect(await decided(w)).toEqual({ items: [], olderThan: null, unreadKinds: [] });
  });

  test("a direct car save is not listed; a request someone answered himself later is", async () => {
    const w = await seed();
    await directSaves(w, 1, () => 5_000);
    const id = await decide(w, "VEHICLE_EDIT", { askedBy: w.owner.userId, by: w.owner.userId, at: 6_000 });
    expect((await decided(w)).items.map((i) => i.id)).toEqual([id]);
  });

  test("a collection change stays listed when its receivable is gone", async () => {
    const w = await seed();
    await decide(w, "COLLECTION");
    await w.t.run(async (ctx) => {
      await ctx.db.delete((await ctx.db.query("receivables").first())!._id);
    });
    expect((await decided(w)).items).toMatchObject([{ kind: "COLLECTION", reason: "salary day" }]);
  });

  test.each(["missing", "of another dealership"])("a cash balance whose application is %s stays listed without its id", async (how) => {
    const w = await seed("a");
    const other = await seed("b", w.t);
    await decide(w, "CASH_BALANCE");
    await w.t.run(async (ctx) => {
      const app = (await ctx.db.query("financeApplications").first())!;
      if (how === "missing") await ctx.db.delete(app._id);
      else await ctx.db.patch(app._id, { orgId: other.orgId });
    });
    const [item] = (await decided(w)).items;
    expect(item).toMatchObject({ kind: "CASH_BALANCE", amount: 7_000 });
    expect(item).not.toHaveProperty("applicationId");
  });
});

describe("the car cost the request asked for", () => {
  test("an approved edit still shows it after the car changed", async () => {
    const w = await seed();
    await decide(w, "VEHICLE_EDIT");
    await w.t.run((ctx) => ctx.db.patch(w.vehicleId, { purchasePrice: 9_000, sourceType: "STOCK" }));
    expect((await decided(w)).items[0].purchaseCost).toBe(9_000);
  });

  test.each([
    ["the request says consignment", { sourceType: "SOURCED", sourceCost: 8_000, purchasePrice: 9_000 }, {}, 8_000],
    ["the request says owned", { sourceType: "STOCK", sourceCost: 8_000, purchasePrice: 9_000 }, { sourceType: "SOURCED" }, 9_000],
    ["a consignment cost was asked", { sourceCost: 8_000 }, { sourceType: "SOURCED" }, 8_000],
    ["a consignment cost was asked, the car is owned by now", { sourceCost: 8_000 }, { sourceType: "STOCK" }, 8_000],
    ["both costs were asked, the car is owned by now", { sourceCost: 8_000, purchasePrice: 9_000 }, { sourceType: "STOCK" }, 8_000],
    ["a purchase price was asked, the car is consignment by now", { purchasePrice: 9_000 }, { sourceType: "SOURCED", sourceCost: 8_000 }, 9_000],
    ["a new car without a type is owned", { sourceCost: 8_000, purchasePrice: 9_000 }, {}, 9_000, "CREATE"],
    ["no cost was asked", { notes: "n" }, {}, undefined],
  ] as const)("%s", async (_name, payload, stored, expected, type: string = "UPDATE") => {
    const w = await seed();
    const id = await decide(w, "VEHICLE_EDIT");
    await patch(w, id, { payload, type });
    await w.t.run((ctx) => ctx.db.patch(w.vehicleId, stored));
    expect((await decided(w)).items[0].purchaseCost).toBe(expected);
  });
});

describe("names and ids stay inside the dealership", () => {
  test("another dealership's rows never appear, and its members are refused", async () => {
    const w = await seed("a");
    const other = await seed("b", w.t);
    for (const kind of KINDS) await decide(w, kind);
    expect((await decided(other)).items).toEqual([]);
    await expect(other.owner.as.query(api.approvalFeed.decided, { orgId: w.orgId })).rejects.toThrow();
  });

  test("another dealership's customer, car and application give nothing", async () => {
    const w = await seed("a");
    const other = await seed("b", w.t);
    const theirs = { ...w, customerId: other.customerId, vehicleId: other.vehicleId };
    const kinds = ["PROFIT", "DEPOSIT", "VEHICLE_EDIT", "VEHICLE_STATUS", "REFUND", "COLLECTION"] as const;
    for (const kind of kinds) await decide(theirs, kind);
    const balanceId = await decide(theirs, "CASH_BALANCE");
    const applicationId = await other.put("financeApplications", { orgId: other.orgId, dealNumber: 7 } as Row<"financeApplications">);
    await patch(w, balanceId, { applicationId });
    const { items } = await decided(w);
    expect(items).toHaveLength(7);
    for (const item of items) {
      for (const field of ["customerId", "customerName", "vehicleId", "vehicleLabel", "applicationId"]) {
        expect(item).not.toHaveProperty(field);
      }
    }
  });

  test.each([
    ["being removed", { offboardingStatus: "PENDING_EXTERNAL_REMOVAL" }],
    ["in another removal state", { offboardingStatus: "EXTERNAL_REMOVAL_RETRYING" }],
  ] as const)("a decider whose membership is %s is not named", async (_name, member) => {
    const w = await seed();
    const leaver = await w.actor("Leaver", [P.APPROVE_REQUESTS], {}, member);
    await decide(w, "REFUND", { by: leaver.userId, askedBy: leaver.userId });
    const [item] = (await decided(w)).items;
    expect(item).not.toHaveProperty("decidedByName");
    expect(item).not.toHaveProperty("askedByName");
  });

  test("a decider with no membership here is not named", async () => {
    const w = await seed("a");
    const other = await seed("b", w.t);
    await decide(w, "DEPOSIT", { by: other.owner.userId });
    expect((await decided(w)).items[0]).not.toHaveProperty("decidedByName");
  });
});

describe("pages", () => {
  test("an empty dealership", async () => {
    const w = await seed();
    expect(await decided(w)).toEqual({ items: [], olderThan: null, unreadKinds: [] });
  });

  test("newest first; equal times stay on one page, in kind then id order", async () => {
    const w = await seed();
    await decide(w, "DEPOSIT", { at: 9_000 });
    for (const kind of ["VEHICLE_STATUS", "PROFIT", "DEPOSIT"] as const) await decide(w, kind, { at: 8_000, asked: 2_000 });
    await decide(w, "REFUND", { at: 7_000 });
    const first = await decided(w, w.owner, { limit: 2 });
    expect(first.items.map((i) => [i.decidedAt, i.kind])).toEqual([
      [9_000, "DEPOSIT"], [8_000, "DEPOSIT"], [8_000, "PROFIT"], [8_000, "VEHICLE_STATUS"],
    ]);
    expect(first.olderThan).toBe(8_000);
    const second = await decided(w, w.owner, { limit: 2, before: 8_000 });
    expect(second.items.map((i) => i.kind)).toEqual(["REFUND"]);
    expect(second.olderThan).toBeNull();
  });

  test("walking the pages gives every decision once, newest first", async () => {
    const w = await seed();
    const expected: string[] = [];
    for (const [n, kind] of KINDS.entries()) {
      // Two decisions of each kind, several of them sharing a time with another kind.
      expected.push(await decide(w, kind, { at: 10_000 + Math.floor(n / 2), asked: 100 + n }));
      expected.push(await decide(w, kind, { at: 20_000 + n * (n % 3), asked: 200 + n }));
    }
    const { pages, items } = await walk(w, 3);
    expect(pages.length).toBeGreaterThan(3);
    expect(items.map((i) => i.id).sort()).toEqual([...expected].sort());
    const times = items.map((i) => i.decidedAt);
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  test("more than 200 direct car saves in front of a real decision lose nothing", async () => {
    const w = await seed();
    const car = await decide(w, "VEHICLE_EDIT", { at: 500, asked: 100 });
    const deposit = await decide(w, "DEPOSIT", { at: 100 });
    await directSaves(w, 450, (n) => 1_000 + n);
    const { pages, items } = await walk(w);
    expect(pages.length).toBeGreaterThan(2);
    // The deposit is older than anything the car edits have read, so it waits for them.
    expect(pages[0]).toMatchObject({ items: [] });
    expect(pages[0].olderThan).not.toBeNull();
    expect(items.map((i) => i.id)).toEqual([car, deposit]);
  });

  test("more than 200 direct car saves at one instant do not hide a decision of that instant", async () => {
    const w = await seed();
    // Inserted first, so it is read last among the rows of its instant.
    const car = await decide(w, "VEHICLE_EDIT", { at: 5_000 });
    await directSaves(w, 250, () => 5_000);
    const older = await decide(w, "VEHICLE_EDIT", { at: 4_000 });
    const { items } = await walk(w);
    expect(items.map((i) => i.id)).toEqual([car, older]);
  });

  test.each([
    [undefined, 20],
    [100, 30],
    [30, 30],
    [2.9, 2],
    [0, 1],
    [-5, 1],
    [Number.NaN, 20],
    [Number.POSITIVE_INFINITY, 20],
  ])("limit %s gives %s decisions", async (limit, expected) => {
    const w = await seed();
    for (let n = 0; n < 35; n++) await decide(w, "DEPOSIT", { at: 5_000 + n, asked: n });
    const page = await decided(w, w.owner, { limit });
    expect(page.items).toHaveLength(expected);
    expect(page.olderThan).toBe(5_035 - expected);
  });

  test("a cursor that is not a number starts at the newest", async () => {
    const w = await seed();
    await decide(w, "DEPOSIT");
    expect((await decided(w, w.owner, { before: Number.NaN })).items).toHaveLength(1);
  });

  test("details that cannot be loaded make their kind unread; the rest still answer", async () => {
    const w = await seed();
    await decide(w, "DEPOSIT");
    const refundId = await decide(w, "REFUND");
    await patch(w, refundId, { amountMinor: 666 });
    // A good refund goes with it: a kind is read whole or named as unread.
    await decide(w, "REFUND", { at: 4_000, asked: 2_000 });
    const answer = await decided(w);
    expect(answer.items.map((i) => i.kind)).toEqual(["DEPOSIT"]);
    expect(answer.unreadKinds).toEqual(["REFUND"]);
  });

  test("the cursor passes an unread kind; the same page asked again lists its decision", async () => {
    const w = await seed();
    await decide(w, "DEPOSIT", { at: 8_000, asked: 3_000 });
    await decide(w, "DEPOSIT", { at: 6_000 });
    const refundId = await decide(w, "REFUND", { at: 7_000 });
    await patch(w, refundId, { amountMinor: 666 });
    const page = { before: 9_000, limit: 2 };
    const broken = await decided(w, w.owner, page);
    expect(broken.items.map((i) => i.decidedAt)).toEqual([8_000]);
    expect(broken.unreadKinds).toEqual(["REFUND"]);
    expect(broken.olderThan).toBe(7_000);
    expect((await decided(w, w.owner, { before: 7_000 })).items.map((i) => i.kind)).toEqual(["DEPOSIT"]);

    await patch(w, refundId, { amountMinor: 200_000 });
    const again = await decided(w, w.owner, page);
    expect(again.items.map((i) => [i.decidedAt, i.kind])).toEqual([[8_000, "DEPOSIT"], [7_000, "REFUND"]]);
    expect(again.unreadKinds).toEqual([]);
  });

  test("a requester's past refusal keeps no live price controls", async () => {
    const w = await seed();
    await decide(w, "PROFIT", { askedBy: w.owner.userId, refused: true });
    const { items } = await decided(w);
    expect(items).toMatchObject([{ kind: "PROFIT" }]);
    expect(items[0]).not.toHaveProperty("approvalBlocked");
    expect(items[0]).not.toHaveProperty("ownPriceRequest");
  });

  test("nothing on any decided row says it can still be decided", async () => {
    const w = await seed();
    for (const kind of KINDS) await decide(w, kind);
    await w.t.run((ctx) => ctx.db.patch(w.vehicleId, { isDeleted: true }));
    await decide(w, "MANUAL_JOURNAL", { at: 6_000, asked: 2_000 }).then((id) => patch(w, id, { currency: undefined }));
    const { items } = await decided(w);
    expect(items).toHaveLength(KINDS.length + 1);
    for (const item of items) {
      expect(item).not.toHaveProperty("approvalBlocked");
      expect(item).not.toHaveProperty("declarationVersion");
    }
  });

  test("a car-less new car request is listed with the cost it asked for", async () => {
    const w = await seed();
    await w.put("vehicleEdits", {
      orgId: w.orgId, requestedBy: w.asker.userId, type: "CREATE", payload: { purchasePrice: 9_000, year: 2020, make: "Kia" },
      createdAt: 1_000, resolvedAt: 5_000, resolvedBy: w.owner.userId, status: "APPROVED",
      vehicleId: nowhere("vehicles"),
    } as Row<"vehicleEdits">);
    expect((await decided(w)).items).toMatchObject([{ vehicleLabel: "2020 Kia", purchaseCost: 9_000 }]);
  });
});
