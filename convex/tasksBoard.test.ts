import { convexTestWithComponents } from "../test-utils/convexTest";
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { Doc, Id } from "./_generated/dataModel";
import schema from "./schema";

const MODULES = import.meta.glob("./**/*.*s");
const ALL = ["view:tasks", "create:tasks", "edit:tasks", "view:customers", "view:vehicles", "view:leads"];
const PAGE = { cursor: null, numItems: 50 };
// 01:30 on 23 December in Amman, while the UTC day is still 22 December.
const AS_OF = Date.parse("2026-12-22T22:30:00Z");
const TODAY = Date.parse("2026-12-22T21:00:00Z"); // 00:00 on the 23rd in Amman
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

type TaskSeed = Partial<Omit<Doc<"tasks">, "_id" | "_creationTime" | "orgId">>;

async function seed() {
  const t = convexTestWithComponents(schema, MODULES);
  async function tenant(subject: string, permissions: string[], orgId?: Id<"organizations">) {
    return await t.run(async (ctx) => {
      const org = orgId ?? (await ctx.db.insert("organizations", { name: subject, createdAt: 1 }));
      const user = await ctx.db.insert("users", { clerkId: subject, email: `${subject}@example.com`, name: subject });
      const role = await ctx.db.insert("roles", { orgId: org, name: subject, permissions });
      await ctx.db.insert("memberships", { orgId: org, userId: user, roleId: role });
      return { orgId: org, userId: user };
    });
  }
  const a = await tenant("alice", ALL);
  const b = await tenant("bob", ALL);
  const links = await t.run(async (ctx) => {
    const customerId = await ctx.db.insert("customers", { orgId: a.orgId, firstName: "Sara", lastName: "K" });
    const vehicleId = await ctx.db.insert("vehicles", {
      orgId: a.orgId, make: "Kia", model: "Rio", year: 2019, mileage: 1, color: "White",
      fuelType: "Gasoline", transmission: "Automatic", sellingPrice: 1, status: "AVAILABLE",
    });
    const leadId = await ctx.db.insert("leads", { orgId: a.orgId, customerId, source: "walk-in", stage: "NEW" });
    return { customerId, vehicleId, leadId };
  });
  async function add(fields: TaskSeed, count = 1) {
    return await t.run(async (ctx) => {
      let id!: Id<"tasks">;
      for (let i = 0; i < count; i++) {
        id = await ctx.db.insert("tasks", {
          orgId: a.orgId, assignedTo: a.userId, title: "Call", dueDate: TODAY + HOUR, status: "PENDING", ...fields,
        });
      }
      return id;
    });
  }
  const as = (subject: string) => t.withIdentity({ subject });
  return { t, a, b, tenant, add, as, alice: as("alice"), ...links };
}

describe("tasks.dueSummary", () => {
  test("counts late, today, the next six days and later by the Amman day", async () => {
    const s = await seed();
    await s.add({ dueDate: TODAY - 1 }); // 23:59 yesterday in Amman, still "today" in UTC
    await s.add({ dueDate: TODAY });
    await s.add({ dueDate: TODAY + DAY - 1 });
    await s.add({ dueDate: TODAY + DAY });
    await s.add({ dueDate: TODAY + 7 * DAY - 1 });
    await s.add({ dueDate: TODAY + 7 * DAY });
    await s.add({ status: "COMPLETED" });
    await s.add({ isDeleted: true });

    const summary = await s.alice.query(api.tasks.dueSummary, { orgId: s.a.orgId, asOf: AS_OF });

    expect(summary.late).toEqual({ count: 1, capped: false });
    expect(summary.days.map((d) => d.count)).toEqual([2, 1, 0, 0, 0, 0, 1]);
    expect(summary.days.map((d) => d.start)).toEqual([0, 1, 2, 3, 4, 5, 6].map((i) => TODAY + i * DAY));
    expect(summary.later).toEqual({ count: 1, capped: false });
    expect(summary.laterStart).toBe(TODAY + 7 * DAY);
  });

  test("uses the dealership's saved time zone", async () => {
    const s = await seed();
    await s.t.run((ctx) => ctx.db.insert("orgSettings", { orgId: s.a.orgId, currency: "JOD", currencySymbol: "JD", enabledPaymentTypes: [], timezone: "UTC" }));
    const summary = await s.alice.query(api.tasks.dueSummary, { orgId: s.a.orgId, asOf: AS_OF });
    expect(summary.days[0].start).toBe(Date.parse("2026-12-22T00:00:00Z"));
  });

  test("an empty list counts zero, and one assignee's counts leave out the others", async () => {
    const s = await seed();
    const empty = await s.alice.query(api.tasks.dueSummary, { orgId: s.a.orgId, asOf: AS_OF });
    expect(empty.late.count + empty.later.count + empty.days.reduce((n, d) => n + d.count, 0)).toBe(0);

    const other = await s.tenant("samer", ALL, s.a.orgId);
    await s.add({});
    await s.add({ assignedTo: other.userId }, 2);
    await s.add({ assignedTo: other.userId, isDeleted: false }); // restored
    const mine = await s.alice.query(api.tasks.dueSummary, { orgId: s.a.orgId, asOf: AS_OF, assignedTo: other.userId });
    expect(mine.days[0].count).toBe(3);
  });

  test("says a count is incomplete above 500 and still counts the other buckets", async () => {
    const s = await seed();
    await s.add({ dueDate: TODAY - DAY }, 500);
    await s.add({});
    const atLimit = await s.alice.query(api.tasks.dueSummary, { orgId: s.a.orgId, asOf: AS_OF });
    expect(atLimit.late).toEqual({ count: 500, capped: false });

    await s.add({ dueDate: TODAY - DAY });
    const over = await s.alice.query(api.tasks.dueSummary, { orgId: s.a.orgId, asOf: AS_OF });
    expect(over.late).toEqual({ count: 500, capped: true });
    expect(over.days[0].count).toBe(1);
  });

  test("does not let a deleted task use up the cap", async () => {
    const s = await seed();
    await s.add({ dueDate: TODAY - DAY, isDeleted: true });
    await s.add({ dueDate: TODAY - DAY }, 500); // rows without isDeleted are live
    const summary = await s.alice.query(api.tasks.dueSummary, { orgId: s.a.orgId, asOf: AS_OF });
    expect(summary.late).toEqual({ count: 500, capped: false });
  });

  test("refuses another organisation, a role without view:tasks and a time that is not a number", async () => {
    const s = await seed();
    await s.tenant("nobody", ["view:customers"], s.a.orgId);
    for (const fn of [api.tasks.dueSummary, api.tasks.finished]) {
      await expect(s.as("bob").query(fn, { orgId: s.a.orgId, asOf: AS_OF })).rejects.toThrow(/not a member/);
      await expect(s.as("nobody").query(fn, { orgId: s.a.orgId, asOf: AS_OF })).rejects.toThrow(/view:tasks/);
      await expect(s.alice.query(fn, { orgId: s.a.orgId, asOf: Number.NaN })).rejects.toThrow(/Invalid date/);
    }
  });
});

describe("tasks.list", () => {
  test("byDue gives open tasks earliest first, across pages, for the whole team or one person", async () => {
    const s = await seed();
    const later = await s.add({ dueDate: TODAY + DAY });
    const first = await s.add({ dueDate: TODAY - DAY });
    await s.add({ status: "COMPLETED", dueDate: 1 });

    const page1 = await s.alice.query(api.tasks.list, {
      orgId: s.a.orgId, byDue: true, paginationOpts: { cursor: null, numItems: 1 },
    });
    const page2 = await s.alice.query(api.tasks.list, {
      orgId: s.a.orgId, byDue: true, paginationOpts: { cursor: page1.continueCursor, numItems: 1 },
    });
    expect([...page1.page, ...page2.page].map((task) => task._id)).toEqual([first, later]);

    const mine = await s.alice.query(api.tasks.list, {
      orgId: s.a.orgId, byDue: true, assignedTo: s.a.userId, paginationOpts: PAGE,
    });
    expect(mine.page.map((task) => task._id)).toEqual([first, later]);
  });

  test("names a linked record only to a person who may open it", async () => {
    const s = await seed();
    await s.add({ customerId: s.customerId, vehicleId: s.vehicleId, leadId: s.leadId });
    await s.tenant("limited", ["view:tasks"], s.a.orgId);

    const args = { orgId: s.a.orgId, byDue: true, paginationOpts: PAGE };
    const full = await s.alice.query(api.tasks.list, args);
    expect(full.page[0]).toMatchObject({ customerName: "Sara K", vehicleName: "2019 Kia Rio", canOpenLead: true });

    const limited = await s.as("limited").query(api.tasks.list, args);
    expect(limited.page[0]).toMatchObject({ customerName: null, vehicleName: null, canOpenLead: false });
    const old = await s.as("limited").query(api.tasks.list, { orgId: s.a.orgId, paginationOpts: PAGE });
    expect(old.page[0].customerName).toBeNull();
  });

  test("the list without byDue names the customer and reads no car or lead", async () => {
    const s = await seed();
    await s.add({ customerId: s.customerId, vehicleId: s.vehicleId, leadId: s.leadId });
    const old = await s.alice.query(api.tasks.list, { orgId: s.a.orgId, paginationOpts: PAGE });
    expect(old.page[0]).toMatchObject({ customerName: "Sara K", vehicleName: null, canOpenLead: false });
  });

  test("byDue leaves out a deleted task and keeps one restored with isDeleted false", async () => {
    const s = await seed();
    await s.add({ isDeleted: true });
    const restored = await s.add({ isDeleted: false });
    const page = await s.alice.query(api.tasks.list, { orgId: s.a.orgId, byDue: true, paginationOpts: PAGE });
    expect(page.page.map((task) => task._id)).toEqual([restored]);
  });

  test("another organisation's tasks stay out of the counts, the finished list and byDue", async () => {
    const s = await seed();
    await s.t.run(async (ctx) => {
      const task = { orgId: s.b.orgId, assignedTo: s.a.userId, title: "Theirs", dueDate: TODAY + HOUR };
      await ctx.db.insert("tasks", { ...task, status: "PENDING" });
      await ctx.db.insert("tasks", { ...task, status: "COMPLETED", closedAt: TODAY });
    });
    for (const assignedTo of [undefined, s.a.userId]) {
      const base = { orgId: s.a.orgId, assignedTo };
      const summary = await s.alice.query(api.tasks.dueSummary, { ...base, asOf: AS_OF });
      expect(summary.days[0].count).toBe(0);
      expect((await s.alice.query(api.tasks.finished, { ...base, asOf: AS_OF })).rows).toEqual([]);
      const list = await s.alice.query(api.tasks.list, { ...base, byDue: true, paginationOpts: PAGE });
      expect(list.page).toEqual([]);
    }
  });

  test("gives no name for a deleted record or one of another organisation", async () => {
    const s = await seed();
    await s.add({ customerId: s.customerId, vehicleId: s.vehicleId, leadId: s.leadId });
    await s.t.run(async (ctx) => {
      await ctx.db.patch(s.customerId, { isDeleted: true });
      await ctx.db.patch(s.vehicleId, { orgId: s.b.orgId });
      await ctx.db.patch(s.leadId, { isDeleted: true });
    });
    const page = await s.alice.query(api.tasks.list, { orgId: s.a.orgId, byDue: true, paginationOpts: PAGE });
    expect(page.page[0]).toMatchObject({ customerName: null, vehicleName: null, canOpenLead: false });
  });
});

describe("finished tasks", () => {
  test("a status change keeps the note unless one is sent, and an empty one clears it", async () => {
    const s = await seed();
    const taskId = await s.add({ statusNote: "Moved: no answer" });
    const read = () => s.t.run((ctx) => ctx.db.get(taskId));
    const set = (status: "COMPLETED" | "PENDING" | "CANCELLED", statusNote?: string) =>
      s.alice.mutation(api.tasks.update, { orgId: s.a.orgId, taskId, status, statusNote });

    await set("COMPLETED");
    // Done then Undo, as the live screen sends them: no note.
    expect(await read()).toMatchObject({ statusNote: "Moved: no answer", closedAt: expect.any(Number) });

    await set("PENDING");
    expect((await read())?.closedAt).toBeUndefined();
    expect((await read())?.statusNote).toBe("Moved: no answer");

    await set("CANCELLED", "Sent to the workshop");
    expect(await read()).toMatchObject({ statusNote: "Sent to the workshop", closedAt: expect.any(Number) });

    await set("PENDING", "");
    expect((await read())?.statusNote).toBe("");
  });

  test("leaves out a task closed after the dealership day of asOf, for the team and one person", async () => {
    const s = await seed();
    const inside = await s.add({ status: "COMPLETED", closedAt: TODAY + DAY - 1 });
    await s.add({ status: "COMPLETED", closedAt: TODAY + DAY });

    for (const assignedTo of [undefined, s.a.userId]) {
      const done = await s.alice.query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF, assignedTo });
      expect(done.rows.map((task) => task._id)).toEqual([inside]);
    }
  });

  test("a task created already closed is stamped", async () => {
    const s = await seed();
    const taskId = await s.alice.mutation(api.tasks.create, {
      orgId: s.a.orgId, assignedTo: s.a.userId, title: "Done", dueDate: 1, status: "COMPLETED",
    });
    expect((await s.t.run((ctx) => ctx.db.get(taskId)))?.closedAt).toEqual(expect.any(Number));
  });

  test("lists the last seven Amman days, newest first, without old, deleted or unstamped rows", async () => {
    const s = await seed();
    await s.add({ status: "COMPLETED" }); // closed before the field existed
    await s.add({ status: "COMPLETED", closedAt: TODAY - 6 * DAY - 1 });
    await s.add({ status: "COMPLETED", closedAt: TODAY, isDeleted: true });
    const oldest = await s.add({ status: "CANCELLED", closedAt: TODAY - 6 * DAY, customerId: s.customerId });
    const newest = await s.add({ status: "COMPLETED", closedAt: TODAY });

    const done = await s.alice.query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF });
    expect(done.rows.map((task) => task._id)).toEqual([newest, oldest]);
    expect(done.rows[1].customerName).toBe("Sara K");
    expect(done.capped).toBe(false);

    const none = await s.alice.query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF, assignedTo: s.b.userId });
    expect(none).toEqual({ rows: [], capped: false, timeZone: "Asia/Amman" });
  });

  test("shows 100 and says when there are more", async () => {
    const s = await seed();
    await s.add({ status: "COMPLETED", closedAt: TODAY }, 100);
    const atLimit = await s.alice.query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF });
    expect([atLimit.rows.length, atLimit.capped]).toEqual([100, false]);
    await s.add({ status: "COMPLETED", closedAt: TODAY, isDeleted: false }); // restored rows share the cap
    const over = await s.alice.query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF });
    expect([over.rows.length, over.capped]).toEqual([100, true]);
  });

  test("501 live open tasks and one deleted are capped, and a restored closure is listed", async () => {
    const s = await seed();
    await s.add({ dueDate: TODAY - DAY, isDeleted: true });
    await s.add({ dueDate: TODAY - DAY }, 500);
    await s.add({ dueDate: TODAY - DAY, isDeleted: false });
    const summary = await s.alice.query(api.tasks.dueSummary, { orgId: s.a.orgId, asOf: AS_OF });
    expect(summary.late).toEqual({ count: 500, capped: true });

    const older = await s.add({ status: "COMPLETED", closedAt: TODAY });
    const restored = await s.add({ status: "COMPLETED", closedAt: TODAY + HOUR, isDeleted: false });
    const newest = await s.add({ status: "COMPLETED", closedAt: TODAY + 2 * HOUR });
    const done = await s.alice.query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF });
    expect(done.rows.map((task) => task._id)).toEqual([newest, restored, older]);
  });

  test("hides linked names from a limited role in the finished list", async () => {
    const s = await seed();
    await s.add({ status: "COMPLETED", closedAt: TODAY, customerId: s.customerId, vehicleId: s.vehicleId, leadId: s.leadId });
    await s.tenant("limited", ["view:tasks"], s.a.orgId);
    const done = await s.as("limited").query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF });
    expect(done.rows[0]).toMatchObject({ customerName: null, vehicleName: null, canOpenLead: false });
  });

  test("merges unmarked and restored closures by time and keeps the newest 100", async () => {
    const s = await seed();
    const made: { id: string; at: number }[] = [];
    const close = async (at: number, isDeleted?: false) => {
      made.push({ id: await s.add({ status: "COMPLETED", closedAt: at, isDeleted }), at });
    };
    for (let i = 0; i < 100; i++) await close(TODAY + 2 * i);
    for (const i of [0, 30, 60, 90, 99]) await close(TODAY + 2 * i + 1, false); // one before, four among the newest
    const done = await s.alice.query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF });
    const newest = made.sort((a, b) => b.at - a.at).slice(0, 100);
    expect(done.rows.map((task) => task._id)).toEqual(newest.map((task) => task.id));
    expect(done.capped).toBe(true);
  });

  test("a newer deleted closure does not push out a live one or count as more", async () => {
    const s = await seed();
    await s.add({ status: "COMPLETED", closedAt: TODAY }, 100);
    await s.add({ status: "COMPLETED", closedAt: TODAY + HOUR, isDeleted: true });
    const done = await s.alice.query(api.tasks.finished, { orgId: s.a.orgId, asOf: AS_OF });
    expect([done.rows.length, done.capped]).toEqual([100, false]);
  });
});

test("both board reads say which time zone they used", async () => {
  const s = await seed();
  const read = async () => {
    const args = { orgId: s.a.orgId, asOf: AS_OF };
    const summary = await s.alice.query(api.tasks.dueSummary, args);
    const done = await s.alice.query(api.tasks.finished, args);
    return [summary.timeZone, done.timeZone];
  };
  expect(await read()).toEqual(["Asia/Amman", "Asia/Amman"]);
  await s.t.run((ctx) =>
    ctx.db.insert("orgSettings", {
      orgId: s.a.orgId, currency: "JOD", currencySymbol: "JD", enabledPaymentTypes: [], timezone: "America/New_York",
    })
  );
  expect(await read()).toEqual(["America/New_York", "America/New_York"]);
});

test("update saves a new priority both ways and leaves it alone when none is sent", async () => {
  const s = await seed();
  const taskId = await s.add({ priority: "LOW" });
  const update = (fields: { priority?: "HIGH" | "LOW"; title?: string }) =>
    s.alice.mutation(api.tasks.update, { orgId: s.a.orgId, taskId, ...fields });
  const read = () =>
    s.t.run(async (ctx) => ({
      priority: (await ctx.db.get(taskId))?.priority,
      history: (await ctx.db.query("taskHistory").collect()).map((entry) => entry.details),
    }));

  await update({ priority: "HIGH" });
  expect(await read()).toEqual({ priority: "HIGH", history: ["Changed priority."] });
  await update({ priority: "LOW" });
  expect(await read()).toEqual({ priority: "LOW", history: ["Changed priority.", "Changed priority."] });
  await update({ priority: "LOW" }); // nothing differs, so nothing is recorded
  await update({ title: "Call again" });
  expect(await read()).toEqual({ priority: "LOW", history: ["Changed priority.", "Changed priority.", "Changed title."] });
});
