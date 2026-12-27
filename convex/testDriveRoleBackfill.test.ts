import { expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import { api, internal } from "./_generated/api";
import schema from "./schema";
import { DEFAULT_ROLE_TEMPLATES } from "./utils/permissions";
import { TEST_DRIVE_MIGRATION } from "./utils/testDriveRoles";

const grant = "manage:test_drives";
const modules = import.meta.glob("./**/*.ts");
const runPage = internal.testDriveRoleBackfill.runPage;

function previous(name: string) {
  const template = DEFAULT_ROLE_TEMPLATES.find(item => item.name === name);
  if (!template) throw new Error("Missing template");
  return template.permissions.filter(key => key !== grant);
}

test("only the four authorized defaults can log and complete without widening sales rights", () => {
  expect(DEFAULT_ROLE_TEMPLATES.filter(role => role.permissions.includes(grant)).map(role => role.name))
    .toEqual(["OWNER", "MANAGER", "SALES", "RECEPTION"]);
  for (const role of DEFAULT_ROLE_TEMPLATES.filter(role => ["SALES", "RECEPTION"].includes(role.name))) {
    for (const key of ["create:sales", "edit:sales", "delete:sales"]) expect(role.permissions).not.toContain(key);
  }
});

test("walk grants only exact seeded defaults and preserves revocation across a restart", async () => {
  const t = convexTestWithComponents(schema, modules);
  const { ids, excluded } = await t.run(async ctx => {
    const orgId = await ctx.db.insert("organizations", { name: "Previous defaults", createdAt: 1 });
    const ids = [];
    for (const name of ["SALES", "MANAGER", "RECEPTION"]) {
      ids.push(await ctx.db.insert("roles", {
        orgId, name, permissions: previous(name).reverse(), isSystemOwnerRole: false, appliedRoleMigrations: ["prior"],
      }));
    }
    const permissions = previous("SALES");
    const excluded = [];
    const restrictions = [
      { name: "SALES", permissions: permissions.slice(1) },
      { name: "SALES", permissions: [...permissions.slice(1), permissions[1]] },
      { name: "SALES", permissions, isDeleted: true },
      { name: "SALES", permissions, isSystemOwnerRole: undefined },
      { name: "SALES", permissions, isSystemOwnerRole: true },
      { name: "Sales", permissions },
      { name: "Custom", permissions },
      { name: "RECEPTION", permissions: previous("RECEPTION"), appliedRoleMigrations: [TEST_DRIVE_MIGRATION] },
      { name: "ACCOUNTANT", permissions: previous("ACCOUNTANT") },
      { name: "SENIOR_ACCOUNTANT", permissions: previous("SENIOR_ACCOUNTANT") },
    ];
    for (const role of restrictions) {
      excluded.push(await ctx.db.insert("roles", { orgId, isSystemOwnerRole: false, ...role }));
    }
    for (let i = 0; i < 90; i++) {
      await ctx.db.insert("roles", { orgId, name: "Other " + i, permissions: [] });
    }
    return { ids, excluded };
  });
  const first = await t.mutation(runPage, { cursor: null });
  expect(first).toMatchObject({ isDone: false, checked: 100, granted: 3 });
  for (const id of ids) {
    const row = await t.run(ctx => ctx.db.get(id));
    if (!row) throw new Error("Missing seeded role");
    expect(row.permissions).toEqual([...previous(row.name).reverse(), grant]);
    expect(row.appliedRoleMigrations).toEqual(["prior", TEST_DRIVE_MIGRATION]);
  }
  await t.run(ctx => ctx.db.patch(ids[0], { permissions: previous("SALES") }));
  const restart = await t.mutation(runPage, { cursor: null });
  expect(restart.granted).toBe(0);
  expect(await t.mutation(runPage, { cursor: restart.continueCursor }))
    .toEqual({ isDone: true, checked: 3, granted: 0, continueCursor: null });
  expect(await t.mutation(runPage, { cursor: null })).toMatchObject({ isDone: true, checked: 0, granted: 0 });
  for (const id of [ids[0], ...excluded]) {
    expect((await t.run(ctx => ctx.db.get(id)))?.permissions).not.toContain(grant);
  }
});

async function editableSalesRole() {
  const t = convexTestWithComponents(schema, modules);
  const { orgId, roleId } = await t.run(async ctx => {
    const orgId = await ctx.db.insert("organizations", { name: "Edited", createdAt: 1 });
    await ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: 1, updatedAt: 1 });
    const userId = await ctx.db.insert("users", { clerkId: "owner-drive", email: "owner@test.com" });
    const owner = await ctx.db.insert("roles", { orgId, name: "OWNER", permissions: [], isSystemOwnerRole: true });
    await ctx.db.insert("memberships", { orgId, userId, roleId: owner });
    const roleId = await ctx.db.insert("roles", {
      orgId, name: "SALES", isSystemOwnerRole: false, permissions: [...previous("SALES"), grant],
    });
    return { orgId, roleId };
  });
  const owner = t.withIdentity({ subject: "owner-drive" });
  return { t, owner, orgId, roleId, expectedRole: { name: "SALES", permissions: [...previous("SALES"), grant] } };
}

test("the drive permission cannot be changed without reviewing the current role", async () => {
  const { t, owner, orgId, roleId, expectedRole } = await editableSalesRole();
  const permissions = previous("SALES");
  const conflict = { data: { code: "ROLE_EDIT_CHANGED" } };
  await expect(owner.mutation(api.roles.update, { orgId, roleId, permissions })).rejects.toMatchObject(conflict);
  await owner.mutation(api.roles.update, { orgId, roleId, expectedRole, permissions });
  const stale = { orgId, roleId, name: "Updated sales", permissions: expectedRole.permissions };
  await expect(owner.mutation(api.roles.update, stale)).rejects.toMatchObject(conflict);
  await expect(owner.mutation(api.roles.update, { ...stale, expectedRole })).rejects.toMatchObject(conflict);
  const current = { name: "SALES", permissions };
  expect(await t.run(ctx => ctx.db.get(roleId))).toMatchObject(current);
  await owner.mutation(api.roles.update, { orgId, roleId, name: "New name" });
  await expect(owner.mutation(api.roles.update, { ...stale, expectedRole: current })).rejects.toMatchObject(conflict);
  await owner.mutation(api.roles.update, { ...stale, expectedRole: { ...current, name: "New name" } });
  expect(await t.run(ctx => ctx.db.get(roleId))).toMatchObject({ name: stale.name, permissions: stale.permissions });
});

test("owner edits before the first page win even if the final set matches an old default", async () => {
  const { t, owner, orgId, roleId, expectedRole } = await editableSalesRole();
  await owner.mutation(api.roles.update, { orgId, roleId, expectedRole, permissions: previous("SALES") });
  expect(await t.mutation(runPage, { cursor: null })).toMatchObject({ granted: 0, checked: 2 });
  expect((await t.run(ctx => ctx.db.get(roleId)))?.permissions).toEqual(previous("SALES"));

  const deleted = await t.run(ctx => ctx.db.insert("roles", {
    orgId, name: "RECEPTION", isDeleted: true, permissions: [], isSystemOwnerRole: false,
  }));
  await owner.mutation(api.memberships.syncRolePermissionsToTemplate, { orgId });
  expect((await t.run(ctx => ctx.db.get(deleted)))?.permissions).toEqual([]);
  expect((await t.run(ctx => ctx.db.get(roleId)))?.permissions).toContain(grant);
});
