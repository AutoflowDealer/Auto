/**
 * SCRUM-1242: `vehicles.getRelations` returns the amounts of a car's expenses to a role holding
 * `view:expenses` and `view:cost_price`, and the costs of its work orders to a role holding
 * `view:cost_price`. Other roles receive the same rows with their non-money facts, and the money
 * fields are absent (never zero). ADR docs/adr/2026-12-23-scrum1242-vehicle-details-costs.md.
 */
import { expect, test, vi } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import { DEFAULT_ROLE_TEMPLATES, SYSTEM_OWNER_ROLE_NAME } from "./utils/permissions";

vi.mock("./rateLimit", () => ({
  rateLimiter: { limit: vi.fn().mockResolvedValue({ ok: true }) },
  checkTenantWriteLimit: vi.fn().mockResolvedValue({ ok: true, retryAfter: 0 }),
}));

const MODULE_GLOB = import.meta.glob("./**/*.*s");

function template(name: string): string[] {
  const found = DEFAULT_ROLE_TEMPLATES.find((candidate) => candidate.name === name);
  if (!found) throw new Error(`No default role template named ${name}`);
  return [...found.permissions];
}

const ROLES = [
  { key: "OWNER", permissions: [], expenseMoney: true, workOrderMoney: true },
  { key: "MANAGER", permissions: template("MANAGER"), expenseMoney: true, workOrderMoney: true },
  { key: "ACCOUNTANT", permissions: template("ACCOUNTANT"), expenseMoney: true, workOrderMoney: true },
  { key: "COST_ONLY", permissions: ["view:vehicles", "view:cost_price"], expenseMoney: false, workOrderMoney: true },
  { key: "EXPENSES_ONLY", permissions: ["view:vehicles", "view:expenses"], expenseMoney: false, workOrderMoney: false },
  { key: "SALES", permissions: template("SALES"), expenseMoney: false, workOrderMoney: false },
  { key: "RECEPTION", permissions: template("RECEPTION"), expenseMoney: false, workOrderMoney: false },
] as const;

/** One distinct number per money field, so a returned value names the field it came through. */
const MONEY = {
  amount: 6_200_001,
  taxAmount: 6_200_002,
  capitalizedAmount: 6_200_003,
  totalCost: 6_200_004,
  partsCost: 6_200_005,
  laborCost: 6_200_006,
} as const;

async function seed() {
  const t = convexTestWithComponents(schema, MODULE_GLOB);

  async function organization(name: string) {
    const orgId = await t.run((ctx) => ctx.db.insert("organizations", { name, createdAt: Date.now() }));
    await t.run((ctx) =>
      ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: Date.now(), updatedAt: Date.now() })
    );
    return orgId;
  }

  async function member(orgId: Awaited<ReturnType<typeof organization>>, clerkId: string, key: string, permissions: readonly string[]) {
    const userId = await t.run((ctx) => ctx.db.insert("users", { clerkId, email: `${clerkId}@test.com`, name: key }));
    const roleId = await t.run((ctx) =>
      ctx.db.insert("roles", {
        orgId,
        name: key === "OWNER" ? SYSTEM_OWNER_ROLE_NAME : `Role ${key}`,
        permissions: [...permissions],
        ...(key === "OWNER" ? { isSystemOwnerRole: true } : {}),
      })
    );
    await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
    return t.withIdentity({ subject: clerkId, clerkId });
  }

  const orgId = await organization("Dealer A");
  const otherOrgId = await organization("Dealer B");
  const members = new Map<string, Awaited<ReturnType<typeof member>>>();
  for (const role of ROLES) {
    members.set(role.key, await member(orgId, `scrum1242_${role.key.toLowerCase()}`, role.key, role.permissions));
  }
  const outsider = await member(otherOrgId, "scrum1242_outsider", "MANAGER", template("MANAGER"));

  const vehicleId = await t.run(async (ctx) => {
    const id = await ctx.db.insert("vehicles", {
      orgId, vin: "VIN1242SENTINEL1", make: "Toyota", model: "Camry", year: 2024, mileage: 10, color: "White",
      fuelType: "Gas", transmission: "Auto", sellingPrice: 25_000, status: "AVAILABLE",
    });
    await ctx.db.insert("expenses", {
      orgId, vehicleId: id, title: "Brake service", amount: MONEY.amount, taxAmount: MONEY.taxAmount,
      capitalizedAmount: MONEY.capitalizedAmount, accountingTreatment: "CAPITALIZED_INVENTORY", date: 1_700_000_000_000,
      category: "REPAIR", vendor: "City Garage", notes: "Front axle",
    });
    await ctx.db.insert("workOrders", {
      orgId, vehicleId: id, status: "OPEN", title: "Intake inspection", totalCost: MONEY.totalCost, notes: "Check tyres",
      tasks: [{ id: "t1", description: "Inspect", partsCost: MONEY.partsCost, laborCost: MONEY.laborCost, mechanicName: "Sami", completed: false }],
    });
    return id;
  });

  return { t, orgId, otherOrgId, vehicleId, members, outsider };
}

test("scenario vehicle-details-cost-amounts-need-cost-access: getRelations serves expense amounts with view:expenses and view:cost_price, and work order costs with view:cost_price", async () => {
  const s = await seed();
  for (const role of ROLES) {
    const relations = await s.members.get(role.key)!.query(api.vehicles.getRelations, { orgId: s.orgId, vehicleId: s.vehicleId });
    const [expense] = relations.expenses;
    const [workOrder] = relations.workOrders;

    // The row and its non-money facts are served to every role.
    expect(expense, role.key).toMatchObject({ title: "Brake service", category: "REPAIR", vendor: "City Garage", notes: "Front axle", status: "PAID" });
    expect(workOrder, role.key).toMatchObject({ title: "Intake inspection", status: "OPEN", notes: "Check tyres" });
    expect(workOrder.tasks[0], role.key).toMatchObject({ id: "t1", description: "Inspect", mechanicName: "Sami", completed: false });

    const expenseMoney = { amount: MONEY.amount, taxAmount: MONEY.taxAmount, capitalizedAmount: MONEY.capitalizedAmount };
    if (role.expenseMoney) {
      expect(expense, role.key).toMatchObject(expenseMoney);
    } else {
      for (const key of Object.keys(expenseMoney)) expect(expense, `${role.key} ${key}`).not.toHaveProperty(key);
    }

    if (role.workOrderMoney) {
      expect(workOrder.totalCost, role.key).toBe(MONEY.totalCost);
      expect(workOrder.tasks[0], role.key).toMatchObject({ partsCost: MONEY.partsCost, laborCost: MONEY.laborCost });
    } else {
      expect(workOrder, role.key).not.toHaveProperty("totalCost");
      expect(workOrder.tasks[0], role.key).not.toHaveProperty("partsCost");
      expect(workOrder.tasks[0], role.key).not.toHaveProperty("laborCost");
    }
  }
});

test("a completed work order linked to its expense is served as the work order list serves it", async () => {
  const s = await seed();
  // The pair of rows that completing a work order stores.
  await s.t.run(async (ctx) => {
    const expenseId = await ctx.db.insert("expenses", {
      orgId: s.orgId, vehicleId: s.vehicleId, title: "Work Order: Gearbox", amount: 1_000, date: 1_700_000_000_000,
      category: "REPAIR", status: "PAID", accountingTreatment: "PERIOD_EXPENSE",
    });
    await ctx.db.insert("workOrders", {
      orgId: s.orgId, vehicleId: s.vehicleId, title: "Gearbox", status: "COMPLETED", totalCost: 1_000, expenseId,
      tasks: [{ id: "t2", description: "Replace", partsCost: 700, laborCost: 300, completed: true }],
    });
  });

  const costOnly = s.members.get("COST_ONLY")!;
  const relations = await costOnly.query(api.vehicles.getRelations, { orgId: s.orgId, vehicleId: s.vehicleId });
  const listed = await costOnly.query(api.workOrders.list, { orgId: s.orgId, vehicleId: s.vehicleId });
  const row = relations.workOrders.find((candidate) => candidate.title === "Gearbox");
  const listedRow = listed.find((candidate) => candidate.title === "Gearbox");
  expect(listedRow).toMatchObject({ totalCost: 1_000, expenseId: expect.any(String) });
  expect(row).toMatchObject({ totalCost: 1_000, expenseId: listedRow?.expenseId });
  const expense = relations.expenses.find((candidate) => candidate._id === listedRow?.expenseId);
  expect(expense).toBeDefined();
  expect(expense).not.toHaveProperty("amount");

  const sales = await s.members.get("SALES")!.query(api.vehicles.getRelations, { orgId: s.orgId, vehicleId: s.vehicleId });
  const salesRow = sales.workOrders.find((candidate) => candidate.title === "Gearbox");
  expect(salesRow).toBeDefined();
  expect(salesRow).not.toHaveProperty("totalCost");
});

test("vehicle details of one organization are not served to a member of another", async () => {
  const s = await seed();
  await expect(s.outsider.query(api.vehicles.getRelations, { orgId: s.orgId, vehicleId: s.vehicleId })).rejects.toThrow();

  // A valid membership in the other dealership cannot authorize this vehicle.
  await expect(
    s.outsider.query(api.vehicles.getRelations, { orgId: s.otherOrgId, vehicleId: s.vehicleId }),
  ).rejects.toThrow("Record not found in this organization.");
});
