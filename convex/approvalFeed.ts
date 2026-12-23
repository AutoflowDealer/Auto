/**
 * SCRUM-1207: the approvals page in one feed, one count and one history. Read-only: every decision still goes
 * through the kind's own mutation, which re-judges everything.
 */
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { MONEY_KINDS } from "./utils/approvalKindsMoney";
import { SHOWROOM_KINDS } from "./utils/approvalKindsSales";
import {
  approvalDetails, approvalKind, type ApprovalEntry, type ApprovalEnv, type ApprovalKind, type ApprovalKindSpec,
} from "./utils/approvalShared";
import { getOrgCurrency } from "./accounting/workflowHooks";
import { isSystemOwnerRole } from "./utils/permissions";
import { hasPlanFeature } from "./utils/subscriptionFeatures";
import { requireTenantAuth } from "./utils/tenancy";

/** Waiting rows one call reads in all, shared evenly between the kinds the person decides. */
const WAITING_ROWS = 200;
const WAITING_KIND_MAX = 100;
const DECIDED_DEFAULT = 20;
const DECIDED_MAX = 30;

function once<K, T>(load: (key: K) => Promise<T>): (key: K) => Promise<T> {
  const seen = new Map<K, Promise<T>>();
  return (key) => {
    const found = seen.get(key) ?? load(key);
    seen.set(key, found);
    return found;
  };
}

/** The one place that says which kinds a person decides: the list, the count and the history all start here. */
async function openDesk(ctx: QueryCtx, orgId: Id<"organizations">) {
  const { user, membership, role } = await requireTenantAuth(ctx, orgId);
  const isOwner = isSystemOwnerRole(role);
  const impersonated = membership.impersonationGrantId !== undefined;
  const currency = once(() => getOrgCurrency(ctx, orgId));
  const env: ApprovalEnv = {
    ctx, orgId, role, isOwner,
    userId: user._id,
    has: (permission) => isOwner || role.permissions.includes(permission),
    currency: () => currency(null),
    userName: once(async (userId) => {
      const found = await ctx.db.get(userId);
      return found?.name ?? found?.email;
    }),
    vehicle: once(async (vehicleId) => {
      const found = await ctx.db.get(vehicleId);
      return found?.orgId === orgId ? found : null;
    }),
    customerName: once(async (customerId) => {
      const found = await ctx.db.get(customerId);
      return found?.orgId === orgId ? `${found.firstName} ${found.lastName}`.trim() : undefined;
    }),
  };
  const kinds: ApprovalKindSpec[] = [];
  for (const spec of [...SHOWROOM_KINDS, ...MONEY_KINDS]) {
    if (!env.has(spec.permission) || (spec.personOnly && impersonated)) continue;
    if (spec.plan && !(await hasPlanFeature(ctx, orgId, spec.plan))) continue;
    kinds.push(spec);
  }
  return { env, kinds };
}

/** One kind that cannot be read is named; the others still answer. */
async function readKinds<T>(kinds: ApprovalKindSpec[], read: (spec: ApprovalKindSpec) => Promise<T>) {
  const unreadKinds: ApprovalKind[] = [];
  const results = await Promise.all(kinds.map(async (spec) => {
    try {
      return [{ kind: spec.kind, value: await read(spec) }];
    } catch (error) {
      console.error(`[approvalFeed] ${spec.kind} could not be read`, error);
      unreadKinds.push(spec.kind);
      return [];
    }
  }));
  return { results: results.flat(), unreadKinds };
}

async function readWaiting(ctx: QueryCtx, orgId: Id<"organizations">) {
  const { env, kinds } = await openDesk(ctx, orgId);
  const share = Math.min(WAITING_KIND_MAX, Math.floor(WAITING_ROWS / Math.max(1, kinds.length)));
  const { results, unreadKinds } = await readKinds(kinds, (spec) => spec.waiting(env, share));
  const entries = results
    .flatMap(({ kind, value }) => value.entries.map((entry) => ({ kind, entry })))
    .sort((a, b) => a.entry.askedAt - b.entry.askedAt);
  const cappedKinds = results.filter(({ value }) => value.more).map(({ kind }) => kind);
  return { env, entries, cappedKinds, unreadKinds };
}

async function present(env: ApprovalEnv, kind: ApprovalKind, entry: ApprovalEntry) {
  return {
    ...(await entry.details()),
    kind,
    id: entry.id,
    askedAt: entry.askedAt,
    askedByName: entry.askedBy ? await env.userName(entry.askedBy) : undefined,
  };
}

const itemFields = {
  ...approvalDetails,
  kind: approvalKind,
  /** The id the kind's own mutation takes. */
  id: v.string(),
  askedAt: v.number(),
  askedByName: v.optional(v.string()),
};

export const waiting = query({
  args: { orgId: v.id("organizations") },
  returns: v.object({
    /** Oldest first. `waitsForOther`: the person asked and may not decide. */
    items: v.array(v.object({ ...itemFields, waitsForOther: v.boolean() })),
    /** Kinds with more waiting than was read. */
    cappedKinds: v.array(approvalKind),
    unreadKinds: v.array(approvalKind),
  }),
  handler: async (ctx, { orgId }) => {
    const { env, entries, cappedKinds, unreadKinds } = await readWaiting(ctx, orgId);
    const items = await Promise.all(entries.map(async ({ kind, entry }) => ({
      ...(await present(env, kind, entry)),
      waitsForOther: entry.waitsForOther === true,
    })));
    return { items, cappedKinds, unreadKinds };
  },
});

export const waitingCount = query({
  args: { orgId: v.id("organizations") },
  returns: v.object({
    /** Requests this person can decide, among those read. */
    count: v.number(),
    /** A kind was cut, so there may be more than `count`. */
    more: v.boolean(),
    unread: v.boolean(),
  }),
  handler: async (ctx, { orgId }) => {
    const { entries, cappedKinds, unreadKinds } = await readWaiting(ctx, orgId);
    return {
      count: entries.filter(({ entry }) => !entry.waitsForOther).length,
      more: cappedKinds.length > 0,
      unread: unreadKinds.length > 0,
    };
  },
});

export const decided = query({
  args: {
    orgId: v.id("organizations"),
    /** The `since` of the page before, for older decisions. */
    before: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  returns: v.object({
    /** Newest decision first. */
    items: v.array(v.object({
      ...itemFields,
      decidedAt: v.number(),
      decidedByName: v.optional(v.string()),
      outcome: v.union(v.literal("APPROVED"), v.literal("REFUSED")),
    })),
    more: v.boolean(),
    /** Every decision that carries a time, from this one on, is listed. Rows without a time are never listed. */
    since: v.union(v.number(), v.null()),
    unreadKinds: v.array(approvalKind),
  }),
  handler: async (ctx, args) => {
    const { env, kinds } = await openDesk(ctx, args.orgId);
    const asked = Number.isFinite(args.limit) ? Math.floor(args.limit!) : DECIDED_DEFAULT;
    const limit = Math.min(DECIDED_MAX, Math.max(1, asked));
    const before = Number.isFinite(args.before) ? args.before! : Number.MAX_SAFE_INTEGER;
    const { results, unreadKinds } = await readKinds(kinds, (spec) => spec.decided(env, before, limit + 1));
    const all = results
      .flatMap(({ kind, value }) => value.map((entry) => ({ kind, entry })))
      .sort((a, b) => b.entry.decidedAt! - a.entry.decidedAt!);
    // The cursor is a time, so decisions made at the same instant stay on one page.
    let end = Math.min(limit, all.length);
    while (end > 0 && end < all.length && all[end].entry.decidedAt === all[end - 1].entry.decidedAt) end++;
    const items = await Promise.all(all.slice(0, end).map(async ({ kind, entry }) => ({
      ...(await present(env, kind, entry)),
      decidedAt: entry.decidedAt!,
      decidedByName: entry.decidedBy ? await env.userName(entry.decidedBy) : undefined,
      outcome: entry.refused ? ("REFUSED" as const) : ("APPROVED" as const),
    })));
    return { items, more: all.length > end, since: items.at(-1)?.decidedAt ?? null, unreadKinds };
  },
});
