import { convexTestWithComponents } from "./convexTest";
import schema from "../convex/schema";

export async function setup(modules: Record<string, () => Promise<unknown>>) {
  const t = convexTestWithComponents(schema, modules);

  const orgId = await t.run((ctx) =>
    ctx.db.insert("organizations", {
      name: "Edits Org",
      createdAt: Date.now(),
    }),
  );

  // Salesperson may request an edit but not resolve one.
  const salespersonId = await t.run((ctx) =>
    ctx.db.insert("users", {
      clerkId: "edit_sales",
      email: "es@test.com",
      name: "Edit Sales",
    }),
  );
  const salesRoleId = await t.run((ctx) =>
    ctx.db.insert("roles", {
      orgId,
      name: "SALES",
      permissions: [
        "view:vehicles",
        "edit:vehicles:request",
        "create:vehicles:request",
      ],
    }),
  );
  await t.run((ctx) =>
    ctx.db.insert("memberships", {
      orgId,
      userId: salespersonId,
      roleId: salesRoleId,
    }),
  );

  const managerId = await t.run((ctx) =>
    ctx.db.insert("users", {
      clerkId: "edit_mgr",
      email: "em@test.com",
      name: "Edit Manager",
    }),
  );
  const managerRoleId = await t.run((ctx) =>
    ctx.db.insert("roles", {
      orgId,
      name: "MANAGER",
      permissions: ["view:vehicles", "edit:vehicles"],
    }),
  );
  await t.run((ctx) =>
    ctx.db.insert("memberships", {
      orgId,
      userId: managerId,
      roleId: managerRoleId,
    }),
  );

  const vehicleId = await t.run((ctx) =>
    ctx.db.insert("vehicles", {
      orgId,
      make: "Nissan",
      model: "Altima",
      status: "AVAILABLE",
      vin: "EDITVIN00001",
      year: 2021,
      mileage: 30000,
      color: "Blue",
      fuelType: "Petrol",
      transmission: "Automatic",
      sellingPrice: 18000,
    }),
  );

  return {
    t,
    orgId,
    vehicleId,
    salespersonId,
    managerId,
    managerRoleId,
    asSalesperson: t.withIdentity({ subject: "edit_sales" }),
    asManager: t.withIdentity({ subject: "edit_mgr" }),
  };
}
