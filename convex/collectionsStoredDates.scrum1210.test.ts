/**
 * SCRUM-1210 (docs/adr/2026-12-24-scrum1210-stored-dates.md): a stored due date or cheque date is always a whole
 * number of milliseconds a `Date` can hold. Anything else is refused and leaves nothing behind.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import schema from "./schema";

const MODULES = import.meta.glob("./**/*.ts");
const VALID = Date.UTC(2027, 0, 15);
const LAST_DATE_MS = 8_640_000_000_000_000;

const NOT_FINITE = "must be a finite timestamp in milliseconds.";
const BAD_DATES: [name: string, value: number, refusal: string][] = [
  ["NaN", Number.NaN, NOT_FINITE],
  ["Infinity", Number.POSITIVE_INFINITY, NOT_FINITE],
  ["past the Date range", LAST_DATE_MS + 1, "is outside the range of a representable date."],
  ["a part of a millisecond", VALID + 0.5, "must be a whole number of milliseconds."],
];

// Notifications schedule sender actions; faked timers keep them from firing after the test.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

async function seed() {
  const t = convexTestWithComponents(schema, MODULES);
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Stored Dates Dealer", createdAt: Date.now() });
    const member = async (subject: string, permissions: string[]) => {
      const userId = await ctx.db.insert("users", { clerkId: subject, email: `${subject}@example.com`, name: subject });
      const roleId = await ctx.db.insert("roles", { orgId, name: subject, permissions });
      await ctx.db.insert("memberships", { orgId, userId, roleId });
      return userId;
    };
    const finance = ["view:finance", "manage:finance", "approve:requests"];
    const requesterId = await member("requester", finance);
    await member("approver", finance);
    await member("viewer", ["view:finance"]);
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Layla", lastName: "Nasser" });
    return { orgId, customerId, requesterId };
  });
  const as = (subject: string) => t.withIdentity({ subject, clerkId: subject });
  return { t, ...ids, requester: as("requester"), approver: as("approver"), viewer: as("viewer") };
}
type Seed = Awaited<ReturnType<typeof seed>>;
type Caller = Seed["requester"];

/** Every application table and the scheduler, so a refusal that leaves any row, journal or command shows. */
const snapshot = (s: Seed) =>
  s.t.run(async (ctx) => {
    const tables = Object.keys(schema.tables) as (keyof typeof schema.tables)[];
    const rows = await Promise.all(tables.map(async (table) => [table, await ctx.db.query(table).collect()] as const));
    return { ...Object.fromEntries(rows), scheduled: await ctx.db.system.query("_scheduled_functions").collect() };
  });

const newReceivable = (s: Seed) =>
  s.requester.mutation(api.collections.createReceivable, {
    orgId: s.orgId, customerId: s.customerId, sourceType: "OTHER", creditSystemKey: "MISCELLANEOUS_INCOME", title: "Damage claim", amount: 100,
    dueDate: VALID, idempotencyKey: "seed-receivable",
  });

const plan = (s: Seed, as: Caller, firstDueDate: number, installmentCount = 3, intervalMonths = 1) =>
  as.mutation(api.collections.createInstallmentPlan, {
    orgId: s.orgId, customerId: s.customerId, title: "Plan", creditSystemKey: "MISCELLANEOUS_INCOME", totalAmount: 300, installmentCount, intervalMonths,
    firstDueDate, idempotencyKey: "plan",
  });

const register = (s: Seed, as: Caller, chequeDate: number) =>
  as.mutation(api.collections.registerCheque, {
    orgId: s.orgId, customerId: s.customerId, bank: "Arab Bank", chequeNumber: "A-1", chequeDate, amount: 500,
  });

const respond = (s: Seed, as: Caller, requestId: Id<"collectionApprovalRequests">, status: "APPROVED" | "REJECTED") =>
  as.mutation(api.collections.respondToApproval, {
    orgId: s.orgId, requestId, status, idempotencyKey: `respond-${status}`,
  });

/** A reschedule request stored before this rule: inserted directly, because the public door now refuses it. */
const storedRequest = (s: Seed, receivableId: Id<"receivables">, requestedDueDate: number) =>
  s.t.run((ctx) =>
    ctx.db.insert("collectionApprovalRequests", {
      orgId: s.orgId, receivableId, customerId: s.customerId, requestedBy: s.requesterId, requestType: "RESCHEDULE",
      status: "PENDING", requestedDueDate, reason: "Asked for time", createdAt: Date.now(), updatedAt: Date.now(),
    })
  );

type Door = {
  door: string;
  label: string;
  /** Who holds the permission the door needs. */
  actor: "requester" | "approver";
  /** Prepares what the door acts on and returns the call under test. */
  arrange: (s: Seed, date: number) => Promise<(as: Caller) => Promise<unknown>>;
  /** The date the accepted command stored. */
  stored: (s: Seed) => Promise<number | undefined>;
};

const DOORS: Door[] = [
  {
    door: "createReceivable", label: "Due date", actor: "requester",
    arrange: async (s, date) => (as) =>
      as.mutation(api.collections.createReceivable, {
        orgId: s.orgId, customerId: s.customerId, sourceType: "OTHER", creditSystemKey: "MISCELLANEOUS_INCOME", title: "Damage claim", amount: 100,
        dueDate: date, idempotencyKey: "create",
      }),
    stored: (s) => s.t.run(async (ctx) => (await ctx.db.query("receivables").unique())?.dueDate),
  },
  {
    door: "createInstallmentPlan", label: "First due date", actor: "requester",
    arrange: async (s, date) => (as) => plan(s, as, date),
    stored: (s) => s.t.run(async (ctx) => (await ctx.db.query("receivables").first())?.dueDate),
  },
  {
    door: "registerCheque", label: "Cheque date", actor: "requester",
    arrange: async (s, date) => (as) => register(s, as, date),
    stored: (s) => s.t.run(async (ctx) => (await ctx.db.query("postDatedCheques").unique())?.chequeDate),
  },
  {
    door: "replaceCheque", label: "Cheque date", actor: "requester",
    arrange: async (s, date) => {
      const chequeId = await register(s, s.requester, VALID);
      return (as) =>
        as.mutation(api.collections.replaceCheque, {
          orgId: s.orgId, chequeId, bank: "Arab Bank", chequeNumber: "A-2", chequeDate: date, amount: 500,
        });
    },
    stored: (s) =>
      s.t.run(async (ctx) =>
        (await ctx.db.query("postDatedCheques").collect()).find((row) => row.chequeNumber === "A-2")?.chequeDate
      ),
  },
  {
    door: "requestApproval (reschedule)", label: "New due date", actor: "requester",
    arrange: async (s, date) => {
      const receivableId = await newReceivable(s);
      return (as) =>
        as.mutation(api.collections.requestApproval, {
          orgId: s.orgId, receivableId, requestType: "RESCHEDULE", requestedDueDate: date, reason: "Asked for time",
        });
    },
    stored: (s) => s.t.run(async (ctx) => (await ctx.db.query("collectionApprovalRequests").unique())?.requestedDueDate),
  },
  {
    door: "respondToApproval (approve a reschedule)", label: "New due date", actor: "approver",
    arrange: async (s, date) => {
      const requestId = await storedRequest(s, await newReceivable(s), date);
      return (as) => respond(s, as, requestId, "APPROVED");
    },
    stored: (s) => s.t.run(async (ctx) => (await ctx.db.query("receivables").unique())?.dueDate),
  },
];

/** One literal-titled test per door, so a regression record can bind each. A first test under load needs the time. */
const TIMEOUT_MS = 30_000;

const doorNamed = (name: string) => {
  const found = DOORS.find((entry) => entry.door === name);
  if (!found) throw new Error(`No door named ${name}`);
  return found;
};

async function refusesEveryBadDate(name: string) {
  const { door, label, actor, arrange } = doorNamed(name);
  for (const [bad, date, refusal] of BAD_DATES) {
    const s = await seed();
    const send = await arrange(s, date);
    const before = await snapshot(s);
    // A request with no usable date at all keeps its older message.
    const message = door === "requestApproval (reschedule)" && bad === "NaN"
      ? "New due date is required for reschedule requests."
      : `${label} ${refusal}`;

    await expect(send(s[actor]), bad).rejects.toThrow(message);
    expect(await snapshot(s), bad).toEqual(before);
  }
}

describe("SCRUM-1210 stored dates: a date that is not a real date", () => {
  test("createReceivable refuses it and stores nothing", () => refusesEveryBadDate("createReceivable"), TIMEOUT_MS);

  test("createInstallmentPlan refuses a bad first or last due date and stores nothing", async () => {
    await refusesEveryBadDate("createInstallmentPlan");

    // The first date is valid; two more years of it are not.
    const s = await seed();
    const before = await snapshot(s);
    await expect(plan(s, s.requester, LAST_DATE_MS - 86_400_000, 3, 12)).rejects.toThrow(`Last due date ${NOT_FINITE}`);
    expect(await snapshot(s)).toEqual(before);
  }, TIMEOUT_MS);

  test("registerCheque refuses it and stores nothing", () => refusesEveryBadDate("registerCheque"), TIMEOUT_MS);

  test("replaceCheque refuses it and leaves the old cheque as it was", () =>
    refusesEveryBadDate("replaceCheque"), TIMEOUT_MS);

  test("requestApproval refuses it for a reschedule and stores nothing", () =>
    refusesEveryBadDate("requestApproval (reschedule)"), TIMEOUT_MS);

  test("respondToApproval refuses to approve a stored reschedule that has it, and still rejects it", async () => {
    await refusesEveryBadDate("respondToApproval (approve a reschedule)");

    const s = await seed();
    const receivableId = await newReceivable(s);
    const requestId = await storedRequest(s, receivableId, Number.POSITIVE_INFINITY);
    const receivableBefore = await s.t.run((ctx) => ctx.db.get(receivableId));

    await respond(s, s.approver, requestId, "REJECTED");

    expect((await s.t.run((ctx) => ctx.db.get(requestId)))?.status).toBe("REJECTED");
    expect(await s.t.run((ctx) => ctx.db.get(receivableId))).toEqual(receivableBefore);
  }, TIMEOUT_MS);
});

describe.each(DOORS)("SCRUM-1210 stored dates: $door", ({ actor, arrange, stored }) => {
  test("stores a valid date", async () => {
    const s = await seed();
    const send = await arrange(s, VALID);
    await send(s[actor]);
    expect(await stored(s)).toBe(VALID);
  }, TIMEOUT_MS);

  test("answers a caller without the permission with the permission refusal, whatever the date", async () => {
    const s = await seed();
    const send = await arrange(s, Number.POSITIVE_INFINITY);
    const before = await snapshot(s);

    await expect(send(s.viewer)).rejects.toThrow("Missing required permissions");
    expect(await snapshot(s)).toEqual(before);
  }, TIMEOUT_MS);
});
