/**
 * SCRUM-1207: the approvals page in one feed and one count. Read-only: every decision still goes through the
 * kind's own mutation, which re-judges everything.
 */
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query, type QueryCtx } from "./_generated/server";
import { getOrgCurrency } from "./accounting/workflowHooks";
import { MONEY_KINDS } from "./utils/approvalKindsMoney";
import { SHOWROOM_KINDS } from "./utils/approvalKindsSales";
import {
  approvalDetails, approvalKind, requestDetails, type ApprovalEnv, type ApprovalKind, type ApprovalKindSpec,
} from "./utils/approvalShared";
import { isSystemOwnerRole } from "./utils/permissions";
import { hasPlanFeature } from "./utils/subscriptionFeatures";
import { requireTenantAuth } from "./utils/tenancy";

/** Waiting rows one call reads in all, shared evenly between the kinds the person decides. */
const WAITING_ROWS = 200;
const WAITING_KIND_MAX = 100;
const DECIDED_PAGE = 20;
const DECIDED_PAGE_MAX = 30;

function once<K, T>(load: (key: K) => Promise<T>): (key: K) => Promise<T> {
  const seen = new Map<K, Promise<T>>();
  return (key) => {
    const found = seen.get(key) ?? load(key);
    seen.set(key, found);
    return found;
  };
}

/** The one place that says which kinds a person decides: the list and the count both start here. */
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
    // As in cashBalanceViews: only a member of this organisation is named, and never by email.
    userName: once(async (userId) => {
      const member = await ctx.db.query("memberships")
        .withIndex("by_org_user", (q) => q.eq("orgId", orgId).eq("userId", userId)).first();
      // A membership being removed is inactive, as in utils/tenancy.ts.
      return member && !member.offboardingStatus ? (await ctx.db.get(userId))?.name : undefined;
    }),
    vehicle: once(async (vehicleId) => {
      const found = await ctx.db.get(vehicleId);
      return found?.orgId === orgId ? found : null;
    }),
    application: once(async (applicationId) => {
      const found = await ctx.db.get(applicationId);
      return found?.orgId === orgId ? found : null;
    }),
    customer: once(async (customerId) => {
      const found = await ctx.db.get(customerId);
      return found?.orgId === orgId
        ? { customerId, customerName: `${found.firstName} ${found.lastName}`.trim() }
        : {};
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

/** Runs one step per kind. A kind that fails is named and the others still answer. */
async function perKind<In extends { kind: ApprovalKind }, Out>(inputs: In[], run: (input: In) => Promise<Out>) {
  const unreadKinds: ApprovalKind[] = [];
  const results = await Promise.all(inputs.map(async (input) => {
    try {
      return [{ kind: input.kind, value: await run(input) }];
    } catch (error) {
      console.error(`[approvalFeed] ${input.kind} could not be read`, error);
      unreadKinds.push(input.kind);
      return [];
    }
  }));
  return { results: results.flat(), unreadKinds };
}

/** Rows and who may decide them. No names, cars or customers: the count stops here. */
async function readWaiting(ctx: QueryCtx, orgId: Id<"organizations">) {
  const { env, kinds } = await openDesk(ctx, orgId);
  const share = Math.min(WAITING_KIND_MAX, Math.floor(WAITING_ROWS / Math.max(1, kinds.length)));
  const { results, unreadKinds } = await perKind(kinds, (spec) => spec.waiting(env, share));
  const cappedKinds = results.filter(({ value }) => value.more).map(({ kind }) => kind);
  return { env, results, cappedKinds, unreadKinds };
}

const item = v.object({
  ...approvalDetails,
  kind: approvalKind,
  /** The id the kind's own mutation takes. */
  id: v.string(),
  askedAt: v.number(),
  askedByName: v.optional(v.string()),
  /** The person asked, or is otherwise refused on this one by the mutation. */
  waitsForOther: v.boolean(),
});

export const waiting = query({
  args: { orgId: v.id("organizations") },
  returns: v.object({
    /** Oldest first. */
    items: v.array(item),
    /** Kinds with more waiting than was read. */
    cappedKinds: v.array(approvalKind),
    unreadKinds: v.array(approvalKind),
  }),
  handler: async (ctx, { orgId }) => {
    const read = await readWaiting(ctx, orgId);
    const shown = await perKind(read.results, ({ kind, value }) => Promise.all(value.entries.map(async (entry) => ({
      ...(await entry.details()),
      kind,
      id: entry.id,
      askedAt: entry.askedAt,
      askedByName: entry.askedBy ? await read.env.userName(entry.askedBy) : undefined,
      waitsForOther: entry.waitsForOther === true,
    }))));
    return {
      items: shown.results.flatMap(({ value }) => value).sort((a, b) => a.askedAt - b.askedAt),
      cappedKinds: read.cappedKinds,
      unreadKinds: [...read.unreadKinds, ...shown.unreadKinds],
    };
  },
});

const decidedItem = v.object({
  ...requestDetails,
  kind: approvalKind,
  id: v.string(),
  askedAt: v.number(),
  askedByName: v.optional(v.string()),
  decidedAt: v.number(),
  decidedByName: v.optional(v.string()),
  outcome: v.union(v.literal("APPROVED"), v.literal("REFUSED")),
  /** What the person who answered wrote. */
  decisionNote: v.optional(v.string()),
});

type Placed = { decidedAt: number; kind: ApprovalKind; id: string };
/** Equal times keep one order, so the same page reads the same twice. */
const newestFirst = (a: Placed, b: Placed) =>
  b.decidedAt - a.decidedAt || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id);

export const decided = query({
  args: { orgId: v.id("organizations"), before: v.optional(v.number()), limit: v.optional(v.number()) },
  returns: v.object({
    /** Newest answer first. */
    items: v.array(decidedItem),
    /** The `before` of the next page; null when nothing older is left. A page can be empty and still have one. */
    olderThan: v.union(v.number(), v.null()),
    unreadKinds: v.array(approvalKind),
  }),
  handler: async (ctx, { orgId, before, limit }) => {
    const upTo = before !== undefined && Number.isFinite(before) ? before : Number.MAX_SAFE_INTEGER;
    const take = limit !== undefined && Number.isFinite(limit)
      ? Math.min(DECIDED_PAGE_MAX, Math.max(1, Math.floor(limit)))
      : DECIDED_PAGE;
    const { env, kinds } = await openDesk(ctx, orgId);
    const read = await perKind(kinds, (spec) => spec.decided(env, upTo, take));

    // A kind that stopped early has not read below its `through`, so the page may not reach below any of them.
    const stops = read.results.flatMap(({ value }) => (value.through === null ? [] : [value.through]));
    const floor = stops.length ? Math.max(...stops) : null;
    const found = read.results
      .flatMap(({ kind, value }) => value.entries.map((entry) => ({ kind, id: entry.id, decidedAt: entry.decidedAt, entry })))
      .filter(({ decidedAt }) => floor === null || decidedAt >= floor)
      .sort(newestFirst);
    let end = Math.min(take, found.length);
    while (end < found.length && found[end].decidedAt === found[end - 1].decidedAt) end += 1;
    const page = found.slice(0, end);

    const perKindPage = read.results
      .map(({ kind }) => ({ kind, entries: page.filter((row) => row.kind === kind).map((row) => row.entry) }))
      .filter(({ entries }) => entries.length > 0);
    const shown = await perKind(perKindPage, ({ kind, entries }) => Promise.all(entries.map(async (entry) => {
      const item = {
        ...(await entry.details()),
        kind,
        id: entry.id,
        askedAt: entry.askedAt,
        askedByName: entry.askedBy ? await env.userName(entry.askedBy) : undefined,
        decidedAt: entry.decidedAt,
        decidedByName: entry.decidedBy ? await env.userName(entry.decidedBy) : undefined,
        outcome: entry.refused ? ("REFUSED" as const) : ("APPROVED" as const),
      };
      // Nothing answered can still be decided.
      delete item.approvalBlocked;
      delete item.declarationVersion;
      return item;
    })));
    return {
      items: shown.results.flatMap(({ value }) => value).sort(newestFirst),
      olderThan: end < found.length ? page[page.length - 1].decidedAt : floor,
      unreadKinds: [...read.unreadKinds, ...shown.unreadKinds],
    };
  },
});

export const waitingCount = query({
  args: { orgId: v.id("organizations") },
  returns: v.object({
    /**
     * Requests this person can answer, among those read. It includes those that can only be refused right now
     * (`approvalBlocked` in `waiting`): refusing them is still their decision. It loads no details, so it may
     * include a kind `waiting` reports as unread.
     */
    count: v.number(),
    /** A kind was cut, so there may be more than `count`. */
    more: v.boolean(),
    unread: v.boolean(),
  }),
  handler: async (ctx, { orgId }) => {
    const { results, cappedKinds, unreadKinds } = await readWaiting(ctx, orgId);
    return {
      count: results.reduce((sum, { value }) => sum + value.entries.filter((entry) => !entry.waitsForOther).length, 0),
      more: cappedKinds.length > 0,
      unread: unreadKinds.length > 0,
    };
  },
});
