/**
 * SCRUM-1207 approvals feed: what every kind of request shares. Read-only; nothing here decides a request.
 * The permission that lets a person decide a kind lives on that kind's spec, and `approvalFeed.ts` is the only
 * reader of it, so the list, the count and the history cannot disagree about who sees what.
 */
import { v, type Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { Permission } from "./permissions";
import type { PlanGate } from "./subscriptionFeatures";

export const approvalKind = v.union(
  v.literal("PROFIT"), v.literal("DEPOSIT"), v.literal("VEHICLE_EDIT"), v.literal("VEHICLE_STATUS"),
  v.literal("REFUND"), v.literal("COLLECTION"), v.literal("CASH_BALANCE"), v.literal("NO_COSTS"),
  v.literal("CASH_DRAWER"), v.literal("MANUAL_JOURNAL"), v.literal("PAYROLL"),
);
export type ApprovalKind = Infer<typeof approvalKind>;

/** Everything about one request beyond who asked and when. An absent field is unknown or not for this person. */
export const approvalDetails = {
  subject: v.optional(v.string()),
  requestType: v.optional(v.string()),
  customerName: v.optional(v.string()),
  customerId: v.optional(v.id("customers")),
  vehicleLabel: v.optional(v.string()),
  vehicleId: v.optional(v.id("vehicles")),
  applicationId: v.optional(v.id("financeApplications")),
  reason: v.optional(v.string()),
  decisionNote: v.optional(v.string()),
  /** Major units of `currency`: what is being asked for. */
  amount: v.optional(v.number()),
  currency: v.optional(v.string()),
  invoiceAmount: v.optional(v.number()),
  paidAmount: v.optional(v.number()),
  requestedProfit: v.optional(v.number()),
  minimumProfit: v.optional(v.number()),
  purchaseCost: v.optional(v.number()),
  expectedCash: v.optional(v.number()),
  countedCash: v.optional(v.number()),
  difference: v.optional(v.number()),
  newDueDate: v.optional(v.number()),
  promisedDate: v.optional(v.number()),
  businessDate: v.optional(v.number()),
  /** Approving is refused right now (a pilot switch, or the car is gone). Refusing still works. */
  approvalBlocked: v.optional(v.boolean()),
  /** What exists on the row and was kept from this person, so a screen can say so. */
  withheld: v.optional(v.array(v.union(v.literal("PROFIT"), v.literal("COST"), v.literal("FIGURES")))),
};
export type ApprovalDetails = Infer<ReturnType<typeof v.object<typeof approvalDetails>>>;

export type ApprovalEntry = {
  id: string;
  askedAt: number;
  askedBy?: Id<"users">;
  /** The mutation refuses this person on their own request. */
  waitsForOther?: boolean;
  decidedAt?: number;
  decidedBy?: Id<"users">;
  refused?: boolean;
  details: () => Promise<ApprovalDetails>;
};

export type ApprovalEnv = {
  ctx: QueryCtx;
  orgId: Id<"organizations">;
  userId: Id<"users">;
  role: Doc<"roles">;
  isOwner: boolean;
  has: (permission: Permission) => boolean;
  currency: () => Promise<string>;
  userName: (userId: Id<"users">) => Promise<string | undefined>;
  vehicle: (vehicleId: Id<"vehicles">) => Promise<Doc<"vehicles"> | null>;
  customerName: (customerId: Id<"customers">) => Promise<string | undefined>;
};

export type ApprovalKindSpec = {
  kind: ApprovalKind;
  /** The permission the kind's own approve mutation requires. */
  permission: Permission;
  /** The mutation refuses an impersonated session. */
  personOnly?: true;
  plan?: PlanGate;
  /** Oldest first, at most `take`; `more` says the list was cut. */
  waiting: (env: ApprovalEnv, take: number) => Promise<{ entries: ApprovalEntry[]; more: boolean }>;
  /** Newest decision first, decided before `before`. A row with no decision time is never returned. */
  decided:(env: ApprovalEnv, before: number, take: number) => Promise<ApprovalEntry[]>;
};

/** The usual kind: an index read per state, then one entry per row. */
export function tableKind<Row>(spec: Omit<ApprovalKindSpec, "waiting" | "decided"> & {
  waitingRows: (env: ApprovalEnv, take: number) => Promise<Row[]>;
  decidedRows:(env: ApprovalEnv, before: number, take: number) => Promise<Row[]>;
  entry: (env: ApprovalEnv, row: Row) => ApprovalEntry | Promise<ApprovalEntry>;
}): ApprovalKindSpec {
  const { waitingRows, decidedRows, entry, ...rest } = spec;
  return {
    ...rest,
    waiting: async (env, take) => {
      const rows = await waitingRows(env, take + 1);
      return { entries: await Promise.all(rows.slice(0, take).map(async (row) => entry(env, row))), more: rows.length > take };
    },
    decided: async (env, before, take) =>
      Promise.all((await decidedRows(env, before, take)).map(async (row) => entry(env, row))),
  };
}

export function vehicleTitle(vehicle: { year?: number; make?: string; model?: string } | null): string | undefined {
  if (!vehicle) return undefined;
  return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ") || undefined;
}
