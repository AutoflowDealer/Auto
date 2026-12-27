import { convexTestWithComponents } from "../test-utils/convexTest";
import { expect, test, describe, vi } from "vitest";
import schema from "./schema";
import { DEFAULT_ROLE_TEMPLATES } from "./utils/permissions";
import { api } from "./_generated/api";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const PERMISSIONS = [
  "manage:test_drives",
  "view:sales",
  "create:vehicles",
  "view:vehicles",
  "edit:vehicles",
  "create:leads",
  "edit:leads",
  "view:leads",
  "view:customers",
  "view:users",
];

async function setup() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const orgId = await t.run((ctx) =>
    ctx.db.insert("organizations", { name: "Test Dealer", createdAt: Date.now() })
  );
  const userId = await t.run((ctx) =>
    ctx.db.insert("users", { clerkId: "user_td1", email: "td@test.com", name: "TD User" })
  );
  const roleId = await t.run((ctx) =>
    ctx.db.insert("roles", { orgId, name: "Admin", permissions: PERMISSIONS })
  );
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
  const asUser = t.withIdentity({ subject: "user_td1", clerkId: "user_td1" });

  const vehicleId = await t.run((ctx) =>
    ctx.db.insert("vehicles", {
      orgId,
      vin: "1HGCM82633A555555",
      make: "Nissan",
      model: "Altima",
      year: 2023,
      color: "Black",
      fuelType: "Gasoline",
      transmission: "Automatic",
      mileage: 2000,
      sellingPrice: 17000,
      status: "AVAILABLE",
    })
  );
  const otherVehicleId = await t.run((ctx) =>
    ctx.db.insert("vehicles", {
      orgId,
      vin: "1HGCM82633A666666",
      make: "Nissan",
      model: "Sentra",
      year: 2023,
      color: "White",
      fuelType: "Gasoline",
      transmission: "Automatic",
      mileage: 1000,
      sellingPrice: 14000,
      status: "AVAILABLE",
    })
  );
  const customerId = await t.run((ctx) =>
    ctx.db.insert("customers", { orgId, firstName: "Huda", lastName: "Mansour" })
  );

  return { t, roleId, orgId, userId, customerId, vehicleId, otherVehicleId, asUser };
}

describe("SCRUM-1218 test drive authority", () => {
  test("reception can log and complete a test drive without any sales write permission", async () => {
    const { t, roleId, orgId, userId, customerId, vehicleId, asUser } = await setup();
    const reception = DEFAULT_ROLE_TEMPLATES.find(role => role.name === "RECEPTION");
    if (!reception) throw new Error("Missing reception template");
    for (const key of ["create:sales", "edit:sales", "delete:sales", "view:sales"]) {
      expect(reception.permissions).not.toContain(key);
    }
    await t.run(ctx => ctx.db.patch(roleId, reception));
    const testDriveId = await asUser.mutation(api.test_drives.create, {
      orgId, customerId, vehicleId, salespersonId: userId, startTime: 100,
    });
    await asUser.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: 200 });
    expect(await t.run(ctx => ctx.db.get(testDriveId))).toMatchObject({ orgId, vehicleId, startTime: 100, endTime: 200 });
    await expect(asUser.query(api.test_drives.list, { orgId })).rejects.toThrow(/forbidden/i);
    await expect(asUser.mutation(api.test_drives.remove, { orgId, testDriveId })).rejects.toThrow(/forbidden/i);
  });

  test("permission does not cross dealership or revive a deleted drive", async () => {
    const { t, orgId, customerId, vehicleId, userId, asUser } = await setup();
    const args = { orgId, customerId, vehicleId, salespersonId: userId, startTime: 50 };
    const { foreign, deleted, foreignCustomer } = await t.run(async ctx => {
      const other = await ctx.db.insert("organizations", { name: "Other", createdAt: 1 });
      const foreignCustomer = await ctx.db.insert("customers", { orgId: other, firstName: "Other", lastName: "Buyer" });
      const foreign = await ctx.db.insert("test_drives", { ...args, orgId: other, customerId: foreignCustomer });
      const deleted = await ctx.db.insert("test_drives", { ...args, isDeleted: true });
      return { foreign, deleted, foreignCustomer };
    });
    await expect(asUser.mutation(api.test_drives.create, { ...args, customerId: foreignCustomer })).rejects.toThrow(/not found/i);
    for (const testDriveId of [foreign, deleted]) {
      await expect(asUser.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: 51 })).rejects.toThrow(/not found/i);
      expect((await t.run(ctx => ctx.db.get(testDriveId)))?.endTime).toBeUndefined();
    }
    expect(await t.run(ctx => ctx.db.query("notifications").collect())).toHaveLength(0);
  });

  test.each(["deleted", "foreign", "sales only", "withdrawn"])("refuses a %s role at both writes", async (kind) => {
    const { t, roleId, orgId, customerId, vehicleId, userId, asUser } = await setup();
    const args = { orgId, customerId, vehicleId, salespersonId: userId, startTime: 100 };
    const testDriveId = await t.run(async (ctx) => {
      const id = await ctx.db.insert("test_drives", args);
      const elsewhere = await ctx.db.insert("organizations", { name: "Other", createdAt: 1 });
      const held = kind === "withdrawn" ? [] : PERMISSIONS;
      await ctx.db.patch(roleId, {
        orgId: kind === "foreign" ? elsewhere : orgId,
        isDeleted: kind === "deleted",
        permissions: kind === "sales only" ? ["create:sales", "edit:sales"] : held,
      });
      return id;
    });
    await expect(asUser.mutation(api.test_drives.create, args)).rejects.toThrow(/forbidden|not allowed/i);
    await expect(asUser.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: 101 })).rejects.toThrow(/forbidden|not allowed/i);
    const drives = await t.run((ctx) => ctx.db.query("test_drives").collect());
    expect(drives).toHaveLength(1);
    expect(drives[0].endTime).toBeUndefined();
    expect(await t.run((ctx) => ctx.db.query("notifications").collect())).toHaveLength(0);
  });

  test("completion preserves the first outcome, and test drive authority cannot delete it", async () => {
    const { t, orgId, customerId, vehicleId, userId, asUser } = await setup();
    const testDriveId = await asUser.mutation(api.test_drives.create, {
      orgId, customerId, vehicleId, salespersonId: userId, startTime: 1,
    });
    const completion = { orgId, testDriveId, endTime: 2, notes: "Returned" };
    await asUser.mutation(api.test_drives.complete, completion);
    const count = await t.run(async (ctx) => (await ctx.db.query("notifications").collect()).length);
    await asUser.mutation(api.test_drives.complete, completion);
    await expect(asUser.mutation(api.test_drives.complete, { ...completion, endTime: 3 })).rejects.toThrow(/completed/i);
    await expect(asUser.mutation(api.test_drives.remove, { orgId, testDriveId })).rejects.toThrow(/forbidden/i);
    expect(await t.run((ctx) => ctx.db.get(testDriveId))).toMatchObject({ endTime: 2, notes: "Returned" });
    expect(await t.run((ctx) => ctx.db.query("notifications").collect())).toHaveLength(count);
  });
});

describe("drive decisions recheck recipients and role standing", () => {
  test.each(["disabled", "temporary", "expired", "deleted role", "foreign role"])("a %s salesperson cannot receive new work", async kind => {
    const { t, asUser, orgId, userId, customerId, vehicleId } = await setup();
    const { salespersonId, testDriveId } = await t.run(async ctx => {
      const salespersonId = await ctx.db.insert("users", {
        clerkId: "other", email: "staff@test.com", disabled: kind === "disabled",
      });
      const other = await ctx.db.insert("organizations", { name: "Other", createdAt: 1 });
      const roleId = await ctx.db.insert("roles", {
        orgId: kind === "foreign role" ? other : orgId, isDeleted: kind === "deleted role", name: "Staff", permissions: [],
      });
      const membershipId = await ctx.db.insert("memberships", { orgId, userId: salespersonId, roleId });
      if (kind === "temporary" || kind === "expired") {
        const impersonationGrantId = await ctx.db.insert("impersonationGrants", {
          actorUserId: salespersonId, targetUserId: userId, orgId, membershipId, reason: "Support",
          grantedAt: 1, expiresAt: kind === "expired" ? 2 : Date.now() + 60_000,
        });
        await ctx.db.patch(membershipId, { impersonationGrantId });
      }
      const testDriveId = await ctx.db.insert("test_drives", { orgId, vehicleId, customerId, salespersonId, startTime: 1 });
      return { salespersonId, testDriveId };
    });
    await expect(asUser.mutation(api.test_drives.create, {
      orgId, customerId, vehicleId, salespersonId, startTime: 50,
    })).rejects.toThrow(/not a member/i);
    const list = await asUser.query(api.memberships.list, {
      orgId, forTestDrive: true, paginationOpts: { cursor: null, numItems: 10 },
    });
    expect(list.page.map(row => row.userId)).toEqual([userId]);
    await asUser.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: 51 });
    expect((await t.run(ctx => ctx.db.get(testDriveId)))?.endTime).toBe(51);
    expect(await t.run(ctx => ctx.db.query("notifications").collect())).toHaveLength(0);
  });

  test.each(["foreign", "deleted"])("a %s role cannot read, change or remove local drive history", async kind => {
    const { t, asUser, orgId, userId, roleId, customerId, vehicleId } = await setup();
    const testDriveId = await t.run(async ctx => {
      const other = await ctx.db.insert("organizations", { name: "Other", createdAt: 1 });
      await ctx.db.patch(roleId, {
        orgId: kind === "foreign" ? other : orgId, isSystemOwnerRole: true, isDeleted: kind === "deleted",
        permissions: [...PERMISSIONS, "delete:sales"],
      });
      return ctx.db.insert("test_drives", { orgId, vehicleId, customerId, salespersonId: userId, startTime: 1 });
    });
    await expect(asUser.query(api.memberships.getMyMembership, { orgId })).rejects.toThrow(/not allowed/i);
    await expect(asUser.query(api.test_drives.list, { orgId })).rejects.toThrow();
    await expect(asUser.query(api.vehicles.getRelations, { orgId, vehicleId })).rejects.toThrow();
    await expect(asUser.mutation(api.test_drives.remove, { orgId, testDriveId })).rejects.toThrow();
    await expect(asUser.mutation(api.roles.update, { orgId, roleId, name: "OWNER" })).rejects.toThrow(/forbidden|not allowed/i);
    expect((await t.run(ctx => ctx.db.get(testDriveId)))?.isDeleted).not.toBe(true);
  });

  test("both live reads leave a future return open for correction", async () => {
    const { t, asUser, orgId, userId, customerId, vehicleId } = await setup();
    const testDriveId = await t.run(ctx => ctx.db.insert("test_drives", {
      orgId, customerId, vehicleId, salespersonId: userId, startTime: 100, endTime: Date.now() + 600_000,
    }));
    const list = await asUser.query(api.test_drives.list, { orgId, vehicleId });
    const related = await asUser.query(api.vehicles.getRelations, { orgId, vehicleId });
    expect(list[0]._id).toBe(testDriveId);
    expect(list[0].endTime).toBeUndefined();
    expect(related.testDrives[0]._id).toBe(testDriveId);
    expect(related.testDrives[0].endTime).toBeUndefined();
    await asUser.mutation(api.test_drives.complete, { orgId, testDriveId });
    const corrected = await asUser.query(api.vehicles.getRelations, { orgId, vehicleId });
    expect(corrected.testDrives[0].endTime).toBeLessThanOrEqual(Date.now());
  });

  test("both live reads exclude removed drives and preserve the others", async () => {
    const { t, asUser, orgId, userId, roleId, customerId, vehicleId } = await setup();
    const args = { orgId, vehicleId, customerId, salespersonId: userId, startTime: 1 };
    const [testDriveId, kept] = await t.run(async ctx => {
      await ctx.db.patch(roleId, { permissions: [...PERMISSIONS, "delete:sales"] });
      return [await ctx.db.insert("test_drives", args), await ctx.db.insert("test_drives", { ...args, startTime: 2 })];
    });
    await asUser.mutation(api.test_drives.remove, { orgId, testDriveId });
    const list = await asUser.query(api.test_drives.list, { orgId, vehicleId });
    const related = await asUser.query(api.vehicles.getRelations, { orgId, vehicleId });
    expect(list.map(row => row._id)).toEqual([kept]);
    expect(related.testDrives.map(row => row._id)).toEqual([kept]);
    expect((await t.run(ctx => ctx.db.get(testDriveId)))?.isDeleted).toBe(true);
  });
});

describe("test_drives.create salesperson tenancy", () => {
  test("refuses a salespersonId that is not a member of the org", async () => {
    const { t, orgId, customerId, vehicleId, asUser } = await setup();

    // A real user, but in a different dealership. `create` verified the vehicle
    // and the customer against the org and never the salesperson — and then
    // notified them, pushing this org's vehicle label and a link into its
    // dashboard to an outsider.
    const outsiderId = await t.run((ctx) =>
      ctx.db.insert("users", { clerkId: "user_outsider", email: "outsider@other.com", name: "Outsider" })
    );

    await expect(
      asUser.mutation(api.test_drives.create, {
        orgId,
        vehicleId,
        customerId,
        salespersonId: outsiderId,
        startTime: Date.now(),
      })
    ).rejects.toThrow(/not a member/i);

    const rows = await t.run((ctx) => ctx.db.query("test_drives").collect());
    expect(rows).toHaveLength(0);
    const notifications = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notifications).toHaveLength(0);
  });

  test("still accepts a salesperson who is a member", async () => {
    const { t, orgId, customerId, vehicleId, userId, asUser } = await setup();

    const id = await asUser.mutation(api.test_drives.create, {
      orgId,
      vehicleId,
      customerId,
      salespersonId: userId,
      startTime: Date.now(),
    });

    const row = await t.run((ctx) => ctx.db.get(id));
    expect(row?.salespersonId).toBe(userId);
  });

  test("refuses a salesperson whose membership is being offboarded", async () => {
    const { t, orgId, customerId, vehicleId, asUser } = await setup();

    // `requireTenantAuth` already refuses to authenticate a membership carrying
    // an offboardingStatus, so a row that merely *exists* is not proof of an
    // active member. Assigning work to one — and notifying them — would keep
    // feeding org data to somebody already on the way out.
    const leaverId = await t.run((ctx) =>
      ctx.db.insert("users", { clerkId: "user_leaver", email: "leaver@test.com", name: "Leaver" })
    );
    const roleId = await t.run((ctx) =>
      ctx.db.insert("roles", { orgId, name: "Sales", permissions: PERMISSIONS })
    );
    await t.run((ctx) =>
      ctx.db.insert("memberships", {
        orgId,
        userId: leaverId,
        roleId,
        offboardingStatus: "PENDING_EXTERNAL_REMOVAL",
        offboardingRequestedAt: Date.now(),
      })
    );

    await expect(
      asUser.mutation(api.test_drives.create, {
        orgId,
        vehicleId,
        customerId,
        salespersonId: leaverId,
        startTime: Date.now(),
      })
    ).rejects.toThrow(/not a member/i);

    const rows = await t.run((ctx) => ctx.db.query("test_drives").collect());
    expect(rows).toHaveLength(0);
    const notifications = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(notifications).toHaveLength(0);
  });
});

describe("test_drives.complete notification targeting", () => {
  test("suppresses the completion notification for an offboarded salesperson", async () => {
    const { t, orgId, customerId, vehicleId, userId, asUser } = await setup();

    // A second, active member takes the booking; the admin completes it. The
    // caller has to be somebody else, because an offboarded membership can no
    // longer authenticate at all.
    const leaverId = await t.run((ctx) =>
      ctx.db.insert("users", { clerkId: "user_leaver2", email: "leaver2@test.com", name: "Leaver" })
    );
    const roleId = await t.run((ctx) =>
      ctx.db.insert("roles", { orgId, name: "Sales", permissions: PERMISSIONS })
    );
    const membershipId = await t.run((ctx) =>
      ctx.db.insert("memberships", { orgId, userId: leaverId, roleId })
    );

    const testDriveId = await asUser.mutation(api.test_drives.create, {
      orgId,
      vehicleId,
      customerId,
      salespersonId: leaverId,
      startTime: Date.now(),
    });

    // Offboarding starts *after* the test drive was booked, which is the normal
    // case: the row is legitimate history, the person is on their way out.
    // Completing it must still succeed — it just must not notify them.
    await t.run((ctx) =>
      ctx.db.patch(membershipId, {
        offboardingStatus: "PENDING_EXTERNAL_REMOVAL",
        offboardingRequestedAt: Date.now(),
      })
    );
    const before = await t.run((ctx) => ctx.db.query("notifications").collect());

    await asUser.mutation(api.test_drives.complete, {
      orgId,
      testDriveId,
      endTime: Date.now(),
    });

    const row = await t.run((ctx) => ctx.db.get(testDriveId));
    expect(row?.endTime).toBeGreaterThan(0);
    const after = await t.run((ctx) => ctx.db.query("notifications").collect());
    expect(after).toHaveLength(before.length);
  });
});

describe("test_drives.create lead stage advance", () => {
  test("advances an open lead for the same customer+vehicle to TEST_DRIVE", async () => {
    const { t, orgId, userId, customerId, vehicleId, asUser } = await setup();

    const leadId = await asUser.mutation(api.leads.create, {
      orgId,
      customerId,
      vehicleId,
      source: "Walk-in",
    });

    await asUser.mutation(api.test_drives.create, {
      orgId,
      vehicleId,
      customerId,
      salespersonId: userId,
      startTime: Date.now(),
    });

    await t.run(async (ctx) => {
      const lead = await ctx.db.get(leadId);
      expect(lead?.stage).toBe("TEST_DRIVE");
    });
  });

  test("advances a vehicle-agnostic open lead too", async () => {
    const { t, orgId, userId, customerId, vehicleId, asUser } = await setup();

    const leadId = await asUser.mutation(api.leads.create, {
      orgId,
      customerId,
      source: "Walk-in",
    });

    await asUser.mutation(api.test_drives.create, {
      orgId,
      vehicleId,
      customerId,
      salespersonId: userId,
      startTime: Date.now(),
    });

    await t.run(async (ctx) => {
      const lead = await ctx.db.get(leadId);
      expect(lead?.stage).toBe("TEST_DRIVE");
    });
  });

  test("does not touch a lead pinned to a different vehicle", async () => {
    const { t, orgId, userId, customerId, vehicleId, otherVehicleId, asUser } = await setup();

    const leadId = await asUser.mutation(api.leads.create, {
      orgId,
      customerId,
      vehicleId: otherVehicleId,
      source: "Walk-in",
    });

    await asUser.mutation(api.test_drives.create, {
      orgId,
      vehicleId,
      customerId,
      salespersonId: userId,
      startTime: Date.now(),
    });

    await t.run(async (ctx) => {
      const lead = await ctx.db.get(leadId);
      expect(lead?.stage).toBe("NEW");
    });
  });

  test("does not move a lead backward or touch WON/LOST leads", async () => {
    const { t, orgId, userId, customerId, vehicleId, asUser } = await setup();

    const negotiatingLeadId = await asUser.mutation(api.leads.create, {
      orgId,
      customerId,
      vehicleId,
      source: "Walk-in",
    });
    await t.run((ctx) => ctx.db.patch(negotiatingLeadId, { stage: "NEGOTIATION" }));

    const customer2Id = await t.run((ctx) =>
      ctx.db.insert("customers", { orgId, firstName: "Samer", lastName: "Odeh" })
    );
    const lostLeadId = await asUser.mutation(api.leads.create, {
      orgId,
      customerId: customer2Id,
      vehicleId,
      source: "Walk-in",
    });
    await t.run((ctx) => ctx.db.patch(lostLeadId, { stage: "LOST" }));

    const testDriveId = await asUser.mutation(api.test_drives.create, {
      orgId,
      vehicleId,
      customerId,
      salespersonId: userId,
      startTime: Date.now(),
    });
    await asUser.mutation(api.test_drives.complete, { orgId, testDriveId, endTime: Date.now() });
    await asUser.mutation(api.test_drives.create, {
      orgId,
      vehicleId,
      customerId: customer2Id,
      salespersonId: userId,
      startTime: Date.now(),
    });

    await t.run(async (ctx) => {
      const negotiating = await ctx.db.get(negotiatingLeadId);
      expect(negotiating?.stage).toBe("NEGOTIATION");

      const lost = await ctx.db.get(lostLeadId);
      expect(lost?.stage).toBe("LOST");
    });
  });
});
