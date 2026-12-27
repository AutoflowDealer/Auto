import { v } from "convex/values";
import { eligibleForDriveGrant, TEST_DRIVE_MIGRATION } from "./utils/testDriveRoles";
import { internalMutation } from "./functions";
import { PERMISSIONS } from "./utils/permissions";

export const runPage = internalMutation({
  args: { cursor: v.union(v.null(), v.string()) },
  returns: v.object({
    checked: v.number(), granted: v.number(), isDone: v.boolean(), continueCursor: v.union(v.null(), v.string()),
  }),
  handler: async (ctx, { cursor }) => {
    const migration = TEST_DRIVE_MIGRATION;
    const done = await ctx.db.query("roleMigrationRuns")
      .withIndex("by_migration", q => q.eq("migration", migration)).unique();
    if (done) return { checked: 0, granted: 0, isDone: true, continueCursor: null };
    const page = await ctx.db.query("roles").paginate({ cursor, numItems: 100 });
    const targets = page.page.filter(eligibleForDriveGrant);
    for (const role of targets) {
      await ctx.db.patch(role._id, {
        permissions: [...role.permissions, PERMISSIONS.MANAGE_TEST_DRIVES],
        appliedRoleMigrations: [...(role.appliedRoleMigrations ?? []), migration],
      });
    }
    if (page.isDone) await ctx.db.insert("roleMigrationRuns", { migration, completedAt: Date.now() });
    return {
      checked: page.page.length, granted: targets.length, isDone: page.isDone,
      continueCursor: page.isDone ? null : page.continueCursor,
    };
  },
});
