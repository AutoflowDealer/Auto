import { describe, expect, test } from "vitest";
import { convexTestWithComponents } from "../test-utils/convexTest";
import schema from "./schema";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { requireTenantAuth } from "./utils/tenancy";
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_TEMPLATES,
  PERMISSIONS,
  PRE_413_OWNER_FALLBACK_PERMISSIONS,
  getInvalidPermissions,
  isSystemOwnerRole,
} from "./utils/permissions";

// SCRUM-1171 S1, owner ruling D7: `view:ads_performance` is held by default by the owner and the
// MANAGER template only, and the owner may grant it to any role. ADR
// docs/adr/2026-12-21-scrum1171-ad-credit-first-touch-cohort.md, section "Permission".

const ADS = "view:ads_performance";

async function seedOrg() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  const orgId = await t.run((ctx) =>
    ctx.db.insert("organizations", { name: "Ads permission dealer", createdAt: Date.now() }),
  );
  await t.run((ctx) =>
    ctx.db.insert("subscriptions", { orgId, plan: "professional", status: "active", createdAt: Date.now(), updatedAt: Date.now() }),
  );
  const ownerUserId = await t.run((ctx) => ctx.db.insert("users", { clerkId: "ads_owner", email: "ads-owner@example.test" }));
  const ownerRoleId = await t.run((ctx) =>
    ctx.db.insert("roles", { orgId, name: "OWNER", permissions: [...ALL_PERMISSIONS], isSystemOwnerRole: true }),
  );
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId: ownerUserId, roleId: ownerRoleId }));
  return { t, orgId };
}

async function addMember(t: Awaited<ReturnType<typeof seedOrg>>["t"], orgId: Id<"organizations">, clerkId: string, roleId: Id<"roles">) {
  const userId = await t.run((ctx) => ctx.db.insert("users", { clerkId, email: `${clerkId}@example.test` }));
  await t.run((ctx) => ctx.db.insert("memberships", { orgId, userId, roleId }));
}

describe("view:ads_performance (SCRUM-1171 D7)", () => {
  test("is a defined permission with the literal wire value", () => {
    expect(PERMISSIONS.VIEW_ADS_PERFORMANCE).toBe(ADS);
    expect(ALL_PERMISSIONS).toContain(ADS);
    expect(getInvalidPermissions([ADS])).toEqual([]);
  });

  test("only the OWNER and MANAGER default templates hold it", () => {
    const holders = DEFAULT_ROLE_TEMPLATES.filter((template) => (template.permissions as string[]).includes(ADS))
      .map((template) => template.name)
      .sort();
    expect(holders).toEqual(["MANAGER", "OWNER"]);
  });

  test("a legacy unflagged OWNER row is not de-owned: the frozen owner set does not include it", () => {
    expect(PRE_413_OWNER_FALLBACK_PERMISSIONS).not.toContain(ADS);
    expect(
      isSystemOwnerRole({ name: "OWNER", permissions: [...PRE_413_OWNER_FALLBACK_PERMISSIONS] }),
    ).toBe(true);
  });

  test("the owner can grant it to a custom role, and the grant admits that role and nobody else", async () => {
    const { t, orgId } = await seedOrg();
    const asOwner = t.withIdentity({ subject: "ads_owner" });

    const withoutRoleId = await t.run((ctx) =>
      ctx.db.insert("roles", { orgId, name: "Sales lead", permissions: [PERMISSIONS.VIEW_LEADS], isSystemOwnerRole: false }),
    );
    await addMember(t, orgId, "ads_without", withoutRoleId);

    const grantedRoleId = await asOwner.mutation(api.roles.create, {
      orgId,
      name: "Marketing",
      permissions: [PERMISSIONS.VIEW_LEADS, ADS],
    });
    await addMember(t, orgId, "ads_granted", grantedRoleId);

    const admit = (subject: string) =>
      t.withIdentity({ subject }).run((ctx) => requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_ADS_PERFORMANCE]));

    await expect(admit("ads_granted")).resolves.toBeDefined();
    await expect(admit("ads_without")).rejects.toThrow(/Missing required permissions/);
    await expect(admit("ads_owner")).resolves.toBeDefined();
  });

  test("the owner can add it to, and remove it from, an existing role", async () => {
    const { t, orgId } = await seedOrg();
    const asOwner = t.withIdentity({ subject: "ads_owner" });
    const roleId = await t.run((ctx) =>
      ctx.db.insert("roles", { orgId, name: "Sales lead", permissions: [PERMISSIONS.VIEW_LEADS], isSystemOwnerRole: false }),
    );
    await addMember(t, orgId, "ads_member", roleId);
    const admit = () =>
      t.withIdentity({ subject: "ads_member" }).run((ctx) => requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_ADS_PERFORMANCE]));

    await expect(admit()).rejects.toThrow(/Missing required permissions/);
    await asOwner.mutation(api.roles.update, { orgId, roleId, permissions: [PERMISSIONS.VIEW_LEADS, ADS] });
    await expect(admit()).resolves.toBeDefined();
    await asOwner.mutation(api.roles.update, { orgId, roleId, permissions: [PERMISSIONS.VIEW_LEADS] });
    await expect(admit()).rejects.toThrow(/Missing required permissions/);
  });

  test("a non-owner cannot grant it to themselves", async () => {
    const { t, orgId } = await seedOrg();
    const roleId = await t.run((ctx) =>
      ctx.db.insert("roles", { orgId, name: "Manager-like", permissions: [PERMISSIONS.MANAGE_USERS, PERMISSIONS.VIEW_USERS], isSystemOwnerRole: false }),
    );
    await addMember(t, orgId, "ads_manager_like", roleId);
    await expect(
      t.withIdentity({ subject: "ads_manager_like" }).mutation(api.roles.update, {
        orgId,
        roleId,
        permissions: [PERMISSIONS.MANAGE_USERS, ADS],
      }),
    ).rejects.toThrow(/Only the organization owner can perform this action/);
    const stored = await t.run((ctx) => ctx.db.get(roleId));
    expect(stored?.permissions).not.toContain(ADS);
  });
});
