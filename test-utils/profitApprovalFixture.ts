import type { convexTestWithComponents } from "./convexTest";
import type schema from "../convex/schema";
import { ALL_PERMISSIONS } from "../convex/utils/permissions";

export async function seedOrg(t: ReturnType<typeof convexTestWithComponents<typeof schema>>, seed: string, minimumProfit: number | undefined) {
  const ids = await t.run(async (ctx) => {
    const orgId = await ctx.db.insert("organizations", {
      name: `Profit ${seed}`,
      createdAt: Date.now(),
    });
    const userId = await ctx.db.insert("users", {
      clerkId: `profit_${seed}`,
      email: `${seed}@profit.example.com`,
      name: "Owner",
    });
    const roleId = await ctx.db.insert("roles", {
      orgId,
      name: "OWNER",
      permissions: ALL_PERMISSIONS,
      isSystemOwnerRole: true,
    });
    await ctx.db.insert("memberships", { orgId, userId, roleId });
    // A second member so the maker-checker guard on application approval has a
    // distinct actor to work with.
    const approverId = await ctx.db.insert("users", {
      clerkId: `profit_approver_${seed}`,
      email: `${seed}-approver@profit.example.com`,
      name: "Approver",
    });
    await ctx.db.insert("memberships", { orgId, userId: approverId, roleId });
    const vehicleId = await ctx.db.insert("vehicles", {
      orgId,
      vin: `VIN-${seed}`,
      make: "Toyota",
      model: "Camry",
      year: 2024,
      color: "White",
      fuelType: "Petrol",
      transmission: "Automatic",
      mileage: 100,
      sellingPrice: 20000,
      minimumProfit,
      status: "AVAILABLE",
    });
    const customerId = await ctx.db.insert("customers", {
      orgId,
      firstName: "Sam",
      lastName: "Buyer",
      email: `${seed}-buyer@example.com`,
    });
    const customerStatusId = await ctx.db.insert("orgCustomerStatuses", {
      orgId,
      label: "Eligible",
      isActive: true,
      order: 1,
    });
    const companyId = await ctx.db.insert("financeCompanies", {
      orgId,
      name: "Finance Co",
      profitRate: 5,
      maxTermMonths: 72,
      gracePeriodMonths: 3,
      isActive: true,
      // The quotation solver refuses a company with no LTV, and the application
      // freezes the company rules at creation.
      defaultLtvPercent: 100,
      adminFees: 0,
    });
    return { orgId, userId, approverId, vehicleId, customerId, customerStatusId, companyId };
  });
  return {
    ...ids,
    asOwner: t.withIdentity({ subject: `profit_${seed}` }),
    asApprover: t.withIdentity({ subject: `profit_approver_${seed}` }),
  };
}

export function financedQuote(ids: Awaited<ReturnType<typeof seedOrg>>, desiredProfit: number | undefined) {
  return {
    orgId: ids.orgId,
    customerId: ids.customerId,
    vehicleId: ids.vehicleId,
    companyId: ids.companyId,
    customerEligibilityStatusIds: [ids.customerStatusId],
    mode: "CONFIGURED_FINANCE_COMPANY" as const,
    vehiclePrice: 20000 + (desiredProfit ?? 0),
    ...(desiredProfit === undefined ? {} : { desiredProfit }),
    downPayment: 2000,
    termMonths: 60,
  };
}
