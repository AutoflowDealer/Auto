import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { DEFAULT_ROLE_TEMPLATES } from "./utils/permissions";

const visits = api.showroomVisits;
const now = Date.parse("2027-03-13T20:30:00Z");
const minute = 60_000;

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });

async function setup() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const data = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", { name: "Cars", createdAt: now });
    const foreign = await ctx.db.insert("organizations", { name: "Other", createdAt: now });
    const permissions = DEFAULT_ROLE_TEMPLATES.find(r => r.name === "RECEPTION")!.permissions;
    const roleId = await ctx.db.insert("roles", { orgId, name: "Reception", permissions: [...permissions] });
    const staff = async (clerkId: string) => {
      const userId = await ctx.db.insert("users", { clerkId, email: clerkId + "@test.com" });
      await ctx.db.insert("memberships", { orgId, userId, roleId });
      return userId;
    };
    const salespersonId = await staff("one");
    const colleague = await staff("two");
    const vehicle = (vin: string) => ctx.db.insert("vehicles", {
      orgId, vin, make: "Nissan", model: "Sentra", year: 2023, color: "White", fuelType: "Gasoline",
      transmission: "Automatic", mileage: 1000, sellingPrice: 14000, status: "AVAILABLE",
    });
    const vehicleId = await vehicle("1HGCM82633A555555");
    const otherCar = await vehicle("1HGCM82633A666666");
    const customerId = await ctx.db.insert("customers", { orgId, firstName: "Test", lastName: "One" });
    const wrong = await ctx.db.insert("customers", { orgId: foreign, firstName: "Test", lastName: "Two" });
    return { orgId, salespersonId, colleague, vehicleId, otherCar, customerId, wrong, roleId };
  });
  const { orgId, salespersonId, customerId, vehicleId } = data;
  const slot = {
    orgId, salespersonId, customerId, vehicleId, bookingKey: crypto.randomUUID(),
    startAt: now + 60 * minute, endAt: now + 90 * minute,
  };
  return { ...data, t, slot, actor: t.withIdentity({ subject: "one" }) };
}

test("one confirmation, bound to the exact details, no premature drive", async () => {
  const { t, actor, slot, otherCar } = await setup();
  const id = await actor.mutation(visits.book, slot);
  expect(await actor.mutation(visits.book, slot)).toBe(id);
  await expect(actor.mutation(visits.book, { ...slot, vehicleId: otherCar })).rejects.toThrow(/confirmation/i);
  expect(await t.run(ctx => ctx.db.query("showroomVisits").collect())).toHaveLength(1);
  expect(await t.run(ctx => ctx.db.query("test_drives").collect())).toHaveLength(0);
});

test("same staff or same car cannot overlap, including enclosure and walk-ins, adjacency works", async () => {
  const { actor, slot, otherCar, colleague } = await setup();
  await actor.mutation(visits.book, slot);
  const next = { ...slot, bookingKey: crypto.randomUUID() };
  for (const change of [{ vehicleId: otherCar }, { salespersonId: colleague }]) {
    await expect(actor.mutation(visits.book, { ...next, ...change })).rejects.toThrow(/reserved/i);
  }
  await expect(actor.mutation(visits.book, { ...next, startAt: now + minute, endAt: slot.endAt + minute }))
    .rejects.toThrow(/reserved/i);
  const { startAt, ...walkIn } = next;
  await expect(actor.mutation(visits.book, walkIn)).rejects.toThrow(/reserved/i);
  await actor.mutation(visits.book, { ...next, startAt: slot.endAt, endAt: slot.endAt + minute });
  const id = await actor.mutation(visits.book, { ...walkIn, endAt: startAt, bookingKey: crypto.randomUUID() });
  expect(id).toBeTruthy();
});

test("reschedule once, preserve history, release previous slot, never revive a cancellation", async () => {
  const { actor, slot, orgId, t } = await setup();
  const first = await actor.mutation(visits.book, slot);
  const move = { ...slot, bookingKey: crypto.randomUUID(), previousId: first, startAt: slot.startAt + minute };
  const second = await actor.mutation(visits.book, move);
  expect(await actor.mutation(visits.book, move)).toBe(second);
  expect(await t.run(ctx => ctx.db.get(first))).toMatchObject({
    startAt: slot.startAt, status: "RESCHEDULED", nextId: second,
  });
  await expect(actor.mutation(visits.book, { ...move, bookingKey: crypto.randomUUID() })).rejects.toThrow();
  await actor.mutation(visits.cancel, { orgId, visitId: second });
  await actor.mutation(visits.cancel, { orgId, visitId: second });
  expect(await actor.mutation(visits.book, move)).toBe(second);
  expect(await t.run(ctx => ctx.db.get(second))).toMatchObject({ status: "CANCELLED" });
  await actor.mutation(visits.book, { ...slot, bookingKey: crypto.randomUUID() });
});

test("foreign customer, revoked permission, missing staff and invalid instants fail closed", async () => {
  const { actor, slot, t, roleId, wrong, colleague } = await setup();
  await t.run(ctx => ctx.db.patch(colleague, { disabled: true }));
  await expect(actor.mutation(visits.book, { ...slot, customerId: wrong })).rejects.toThrow(/not found/i);
  await expect(actor.mutation(visits.book, { ...slot, salespersonId: colleague })).rejects.toThrow(/staff/i);
  for (const change of [{ endAt: slot.startAt }, { startAt: Number.NaN }, { endAt: Infinity }, { startAt: now - minute }]) {
    await expect(actor.mutation(visits.book, { ...slot, ...change })).rejects.toThrow(/valid time/i);
  }
  await expect(actor.mutation(visits.book, { ...slot, bookingKey: " " })).rejects.toThrow(/confirmation/i);
  await t.run(ctx => ctx.db.patch(roleId, { permissions: [] }));
  await expect(actor.mutation(visits.book, slot)).rejects.toThrow(/permission/i);
  expect(await t.run(ctx => ctx.db.query("showroomVisits").collect())).toHaveLength(0);
});

test("use the dealership day, preserve a missed visit and only offer one follow-up", async () => {
  const { t, actor, slot, orgId, roleId } = await setup();
  const visitId = await actor.mutation(visits.book, slot);
  const visit = { orgId, visitId };
  const day = (asOf: number) => actor.query(visits.day, { orgId, asOf, paginationOpts: { cursor: null, numItems: 10 } });
  expect((await day(now)).page).toHaveLength(0);
  expect((await day(slot.startAt)).page).toMatchObject([{ _id: visitId, status: "BOOKED" }]);
  await expect(actor.mutation(visits.miss, visit)).rejects.toThrow(/ended/i);
  vi.setSystemTime(slot.endAt);
  await actor.mutation(visits.miss, visit);
  await actor.mutation(visits.miss, visit);
  await expect(actor.mutation(visits.arrive, visit)).rejects.toThrow(/booking/i);
  const request = { ...visit, title: "Agree another time", dueDate: slot.endAt + minute };
  await expect(actor.mutation(visits.followUp, request)).rejects.toThrow(/permission/i);
  await t.run(async ctx => {
    const role = await ctx.db.get(roleId);
    await ctx.db.patch(roleId, { permissions: [...role!.permissions, "view:tasks", "create:tasks"] });
  });
  const task = await actor.mutation(visits.followUp, request);
  await t.run(ctx => ctx.db.patch(task, { status: "COMPLETED" }));
  expect(await actor.mutation(visits.followUp, request)).toBe(task);
  await t.run(ctx => ctx.db.patch(task, { isDeleted: true }));
  await expect(actor.mutation(visits.followUp, request)).rejects.toThrow(/unavailable/i);
  const replacement = await actor.mutation(visits.book, {
    ...slot, previousId: visitId, bookingKey: crypto.randomUUID(), startAt: slot.endAt + minute, endAt: slot.endAt + 5 * minute,
  });
  expect(await t.run(ctx => ctx.db.get(visitId))).toMatchObject({ status: "MISSED", nextId: replacement });
  expect(await t.run(ctx => ctx.db.query("tasks").collect())).toMatchObject([{ _id: task, status: "COMPLETED" }]);
  expect(await t.run(ctx => ctx.db.query("taskHistory").collect())).toMatchObject([{ taskId: task, action: "CREATE" }]);
});

test("only serve reminders for the original live slot, with current staff access and no outbound contact", async () => {
  const { t, actor, slot, orgId, roleId } = await setup();
  const reminded = { ...slot, reminderAt: slot.startAt - minute };
  const first = await actor.mutation(visits.book, reminded);
  const second = await actor.mutation(visits.book, { ...reminded, previousId: first, bookingKey: crypto.randomUUID() });
  const later = { ...reminded, startAt: slot.endAt, endAt: slot.endAt + minute, reminderAt: slot.endAt - minute };
  const cancelled = await actor.mutation(visits.book, { ...later, bookingKey: crypto.randomUUID() });
  await actor.mutation(visits.cancel, { orgId, visitId: cancelled });
  await actor.mutation(visits.book, { ...later, bookingKey: crypto.randomUUID() });
  await vi.advanceTimersByTimeAsync(reminded.reminderAt - now);
  await t.finishInProgressScheduledFunctions();
  expect((await t.run(ctx => ctx.db.get(second)))?.remindedAt).toBeDefined();
  await t.run(ctx => ctx.db.patch(roleId, { permissions: [] }));
  await vi.advanceTimersByTimeAsync(later.reminderAt - reminded.reminderAt);
  await t.finishInProgressScheduledFunctions();
  expect(await t.run(ctx => ctx.db.query("notifications").collect())).toMatchObject([
    { userId: slot.salespersonId, type: "showroom.reminder" },
  ]);
});

test("arrival and completion validate the quote and preserve the original outcome across retries", async () => {
  const { t, actor, slot, orgId, roleId, otherCar } = await setup();
  const leadId = await t.run(ctx => ctx.db.insert("leads", {
    orgId, customerId: slot.customerId, vehicleId: slot.vehicleId, source: "Dealer", stage: "INTERESTED",
  }));
  await expect(actor.mutation(visits.book, { ...slot, leadId, vehicleId: otherCar })).rejects.toThrow(/matching lead/i);
  const visitId = await actor.mutation(visits.book, { ...slot, leadId });
  const visit = { orgId, visitId };
  await expect(actor.mutation(visits.complete, { ...visit, outcome: "Interested" })).rejects.toThrow(/arrived/i);
  vi.setSystemTime(slot.startAt);
  await actor.mutation(visits.arrive, visit);
  await actor.mutation(visits.arrive, visit);
  const quoteId = await t.run(ctx => ctx.db.insert("quotes", {
    orgId, customerId: slot.customerId, vehicleId: otherCar, vehiclePrice: 14000, downPayment: 0, termMonths: 0,
    leadId, status: "SHARED", createdAt: now, createdBy: slot.salespersonId,
  }));
  const args = { ...visit, outcome: "Asked for quote", quoteId };
  await expect(actor.mutation(visits.complete, args)).rejects.toThrow(/permission/i);
  await t.run(async ctx => {
    const role = await ctx.db.get(roleId);
    await ctx.db.patch(roleId, { permissions: [...role!.permissions, "view:sales"] });
  });
  await expect(actor.mutation(visits.complete, args)).rejects.toThrow(/matching quote/i);
  await t.run(ctx => ctx.db.patch(quoteId, { vehicleId: slot.vehicleId }));
  await actor.mutation(visits.complete, args);
  await actor.mutation(visits.complete, args);
  await expect(actor.mutation(visits.complete, { ...args, outcome: "Changed" })).rejects.toThrow(/arrived/i);
  expect(await t.run(ctx => ctx.db.get(visitId))).toMatchObject({ status: "COMPLETED", quoteId, leadId, outcome: args.outcome });
});

test("inventory reservations drain before their dependencies on reset and before any resumed purge cursor", async () => {
  const { RESET_TABLES_FOR_TEST } = await import("./orgFinancialReset");
  const index = RESET_TABLES_FOR_TEST.indexOf("showroomVisits");
  expect(index).toBeGreaterThanOrEqual(0);
  for (const table of ["quotes", "test_drives", "vehicles"]) {
    expect(RESET_TABLES_FOR_TEST.indexOf(table)).toBeGreaterThan(index);
  }
  const { t, actor, slot, orgId } = await setup();
  const id = await actor.mutation(visits.book, slot);
  const foreignId = await t.run(async ctx => {
    const other = await ctx.db.insert("organizations", { name: "Second", createdAt: now });
    const { _id, _creationTime, ...data } = (await ctx.db.get(id))!;
    await ctx.db.insert("users", { clerkId: "admin", email: "admin@autoflow.dev" });
    await ctx.db.patch(orgId, { name: "QA TEST visit purge", suspended: true });
    return ctx.db.insert("showroomVisits", { ...data, orgId: other });
  });
  vi.stubEnv("SUPER_ADMIN_EMAILS", "admin@autoflow.dev");
  try {
    const { ORGANIZATION_DELETION_STEPS } = await import("./adminOrgs");
    const { requestId } = await t.withIdentity({ subject: "admin" }).mutation(api.adminOrgs.hardDeleteOrg, {
      orgId, confirmName: "QA TEST visit purge",
    });
    await t.run(ctx => ctx.db.patch(requestId, { currentStepIndex: ORGANIZATION_DELETION_STEPS.length - 1 }));
    for (let batch = 0; batch < 8 && await t.run(ctx => ctx.db.get(id)); batch++) {
      await t.mutation(internal.adminOrgs.runDeletionRequestBatch, { requestId });
    }
    expect(await t.run(ctx => ctx.db.get(id))).toBeNull();
    expect(await t.run(ctx => ctx.db.get(foreignId))).not.toBeNull();
  } finally {
    vi.unstubAllEnvs();
  }
});

test("starting a drive once advances only the selected lead and requires a return before closing", async () => {
  const { t, actor, slot, orgId, roleId } = await setup();
  const newLead = () => t.run(ctx => ctx.db.insert("leads", {
    orgId, customerId: slot.customerId, vehicleId: slot.vehicleId, stage: "NEW", source: "Visit",
  }));
  const leadId = await newLead();
  const unrelated = await newLead();
  const visitId = await actor.mutation(visits.book, { ...slot, leadId });
  const visit = { orgId, visitId };
  await expect(actor.mutation(visits.startDrive, visit)).rejects.toThrow(/arrived/i);
  vi.setSystemTime(slot.startAt);
  await actor.mutation(visits.arrive, visit);
  const drive = await actor.mutation(visits.startDrive, visit);
  expect(await actor.mutation(visits.startDrive, visit)).toBe(drive);
  expect(await t.run(ctx => ctx.db.query("test_drives").collect())).toMatchObject([
    { _id: drive, customerId: slot.customerId, salespersonId: slot.salespersonId, vehicleId: slot.vehicleId, startTime: slot.startAt },
  ]);
  expect((await t.run(ctx => ctx.db.get(leadId)))?.stage).toBe("TEST_DRIVE");
  expect((await t.run(ctx => ctx.db.get(unrelated)))?.stage).toBe("NEW");
  await t.run(async ctx => {
    const role = await ctx.db.get(roleId);
    await ctx.db.patch(roleId, { permissions: [...role!.permissions, "delete:sales"] });
    await ctx.db.insert("users", { clerkId: "admin", email: "admin@autoflow.dev" });
  });
  vi.stubEnv("SUPER_ADMIN_EMAILS", "admin@autoflow.dev");
  try {
    await expect(t.withIdentity({ subject: "admin" }).mutation(api.adminData.adminHardDelete, {
      table: "test_drives", id: drive,
    })).rejects.toThrow(/visit/i);
  } finally {
    vi.unstubAllEnvs();
  }
  await expect(actor.mutation(api.test_drives.remove, { orgId, testDriveId: drive })).rejects.toThrow(/visit/i);
  const close = { ...visit, outcome: "Interested" };
  await expect(actor.mutation(visits.complete, close)).rejects.toThrow(/return/i);
  vi.setSystemTime(slot.endAt);
  await actor.mutation(api.test_drives.complete, { orgId, testDriveId: drive, endTime: slot.endAt });
  await actor.mutation(visits.complete, close);
  expect(await t.run(ctx => ctx.db.get(visitId))).toMatchObject({ status: "COMPLETED", testDriveId: drive });
});

test("a second employee cannot issue the same car through either route until its return", async () => {
  const { actor, t, slot, orgId, colleague, otherCar } = await setup();
  const second = t.withIdentity({ subject: "two" });
  const firstId = await actor.mutation(visits.book, slot);
  const nextId = await second.mutation(visits.book, {
    ...slot, salespersonId: colleague, bookingKey: crypto.randomUUID(), startAt: slot.endAt, endAt: slot.endAt + minute,
  });
  vi.setSystemTime(slot.startAt);
  await actor.mutation(visits.arrive, { orgId, visitId: firstId });
  const first = await actor.mutation(visits.startDrive, { orgId, visitId: firstId });
  vi.setSystemTime(slot.endAt);
  const next = { orgId, visitId: nextId };
  await second.mutation(visits.arrive, next);
  const direct = { orgId, customerId: slot.customerId, vehicleId: slot.vehicleId, salespersonId: colleague, startTime: slot.endAt };
  await expect(second.mutation(visits.startDrive, next)).rejects.toThrow(/outstanding/i);
  await expect(second.mutation(api.test_drives.create, direct)).rejects.toThrow(/reserved/i);
  await expect(actor.mutation(api.test_drives.create, {
    ...direct, salespersonId: slot.salespersonId, vehicleId: otherCar,
  })).rejects.toThrow(/outstanding/i);
  await actor.mutation(api.test_drives.complete, { orgId, testDriveId: first, endTime: slot.endAt });
  const id = await second.mutation(visits.startDrive, next);
  expect(id).not.toBe(first);
});

test("a future return cannot release an active drive", async () => {
  const { actor, slot, orgId } = await setup();
  const visitId = await actor.mutation(visits.book, slot);
  vi.setSystemTime(slot.startAt);
  await actor.mutation(visits.arrive, { orgId, visitId });
  const testDriveId = await actor.mutation(visits.startDrive, { orgId, visitId });
  await expect(actor.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: slot.endAt }))
    .rejects.toThrow(/return time/i);
});

test("a suspended reset can split rebooked rows without losing their car early or delivering a reminder", async () => {
  const { runContinuationBatch, resetOrgToCompletion } = await import("../test-utils/orgResetFixtures");
  const { actor, slot, t, orgId } = await setup();
  const previousId = await actor.mutation(visits.book, slot);
  await actor.mutation(visits.book, {
    ...slot, previousId, bookingKey: crypto.randomUUID(), reminderAt: slot.startAt - minute,
  });
  await t.run(ctx => ctx.db.patch(orgId, { suspended: true, suspendedAt: now }));
  await runContinuationBatch(t, orgId, 1);
  expect(await t.run(ctx => ctx.db.query("showroomVisits").collect())).toHaveLength(1);
  expect(await t.run(ctx => ctx.db.get(slot.vehicleId))).not.toBeNull();
  await resetOrgToCompletion(t, orgId, 1);
  await t.run(ctx => ctx.db.patch(orgId, { suspended: false }));
  await vi.advanceTimersByTimeAsync(slot.startAt - now);
  await t.finishInProgressScheduledFunctions();
  expect(await t.run(ctx => ctx.db.query("showroomVisits").collect())).toHaveLength(0);
  expect(await t.run(ctx => ctx.db.query("notifications").collect())).toHaveLength(0);
  expect(await t.run(ctx => ctx.db.get(slot.vehicleId))).toBeNull();
  expect(await t.run(ctx => ctx.db.get(slot.customerId))).not.toBeNull();
});

test("standalone creation and restore respect the current slot, and cancellation releases it", async () => {
  const { actor, slot, orgId, t, colleague, otherCar } = await setup();
  const other = t.withIdentity({ subject: "two" });
  const visitId = await actor.mutation(visits.book, slot);
  vi.setSystemTime(slot.startAt);
  const direct = { orgId, vehicleId: slot.vehicleId, salespersonId: colleague, customerId: slot.customerId, startTime: slot.startAt };
  await expect(other.mutation(api.test_drives.create, direct)).rejects.toThrow(/reserved/i);
  await expect(other.mutation(api.test_drives.create, {
    ...direct, vehicleId: otherCar, salespersonId: slot.salespersonId,
  })).rejects.toThrow(/reserved/i);
  const id = await t.run(async ctx => {
    await ctx.db.insert("users", { clerkId: "admin", email: "admin@autoflow.dev" });
    return ctx.db.insert("test_drives", { ...direct, isDeleted: true });
  });
  vi.stubEnv("SUPER_ADMIN_EMAILS", "admin@autoflow.dev");
  try {
    await expect(t.withIdentity({ subject: "admin" }).mutation(api.adminData.adminRestoreRecords, {
      table: "test_drives", ids: [id],
    })).rejects.toThrow(/reserved/i);
  } finally {
    vi.unstubAllEnvs();
  }
  await actor.mutation(visits.cancel, { orgId, visitId });
  await other.mutation(api.test_drives.create, direct);
});

test("an early arrival reserves the gap and only its own drive can start there", async () => {
  const { actor, slot, orgId } = await setup();
  const visitId = await actor.mutation(visits.book, slot);
  await expect(actor.mutation(visits.arrive, { orgId, visitId })).rejects.toThrow(/booking day/i);
  vi.setSystemTime(slot.startAt - minute);
  await actor.mutation(visits.arrive, { orgId, visitId });
  await expect(actor.mutation(api.test_drives.create, {
    orgId, vehicleId: slot.vehicleId, salespersonId: slot.salespersonId, customerId: slot.customerId, startTime: now,
  })).rejects.toThrow(/reserved/i);
  await actor.mutation(visits.startDrive, { orgId, visitId });
});

test("an expired reservation still leaves its car out until returned, even for a different staff member", async () => {
  const { actor, slot, orgId, colleague } = await setup();
  const visitId = await actor.mutation(visits.book, slot);
  vi.setSystemTime(slot.startAt);
  await actor.mutation(visits.arrive, { orgId, visitId });
  const testDriveId = await actor.mutation(visits.startDrive, { orgId, visitId });
  vi.setSystemTime(slot.endAt);
  const direct = { orgId, customerId: slot.customerId, vehicleId: slot.vehicleId, salespersonId: colleague };
  await expect(actor.mutation(api.test_drives.create, direct)).rejects.toThrow(/outstanding/i);
  await actor.mutation(api.test_drives.complete, { orgId, testDriveId });
  await actor.mutation(api.test_drives.create, direct);
});

test("a legacy future end time stays reserved until an actual return and cannot be edited afterwards", async () => {
  const { actor, t, slot, orgId } = await setup();
  const args = { orgId, vehicleId: slot.vehicleId, salespersonId: slot.salespersonId, customerId: slot.customerId, startTime: now };
  const testDriveId = await t.run(ctx => ctx.db.insert("test_drives", { ...args, endTime: slot.endAt, isDeleted: false }));
  await expect(actor.mutation(api.test_drives.create, args)).rejects.toThrow(/outstanding/i);
  await actor.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: now });
  vi.setSystemTime(now + minute);
  await expect(actor.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: now + minute }))
    .rejects.toThrow(/already/i);
  await actor.mutation(api.test_drives.create, { ...args, startTime: now + minute });
});
