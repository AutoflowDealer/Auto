/**
 * SCRUM-1207 approvals feed: what every kind of request shares. Read-only; nothing here decides a request.
 * The permission that lets a person decide a kind lives on that kind's spec, and `approvalFeed.ts` is the only
 * reader of it, so the list and the count cannot disagree about who sees what.
 */
import { v, type Infer, type ObjectType } from "convex/values";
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
  /** The `expectedVersion` that confirming a no-cost closeout takes. */
  declarationVersion: v.optional(v.number()),
  reason: v.optional(v.string()),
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
  /** Approving is refused right now (a pilot switch, the car is gone, no recorded currency). Refusing still works. */
  approvalBlocked: v.optional(v.boolean()),
  /** What exists on the row and was not given to this person, so a screen can say so. */
  withheld: v.optional(v.array(v.union(v.literal("PROFIT"), v.literal("COST"), v.literal("FIGURES")))),
};
export type ApprovalDetails = ObjectType<typeof approvalDetails>;

export type ApprovalEntry = {
  id: string;
  askedAt: number;
  askedBy?: Id<"users">;
  /**
   * The mutation refuses this person: their own request, a deal they hold the cash of, or a payroll run that pays
   * them. Not every own request is marked: a cash balance can still be refused to the person who asked.
   */
  waitsForOther?: boolean;
  /** Loaded for the list only; the count never calls it. */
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
  /** A member of this dealership only. */
  userName: (userId: Id<"users">) => Promise<string | undefined>;
  vehicle: (vehicleId: Id<"vehicles">) => Promise<Doc<"vehicles"> | null>;
  /** The id and name of a customer of this dealership, or neither. */
  customer: (customerId: Id<"customers">) => Promise<{ customerId?: Id<"customers">; customerName?: string }>;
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
};

/** The usual kind: an index read, then one entry per row. `null`: the mutation would take neither answer. */
export function tableKind<Row>(spec: Omit<ApprovalKindSpec, "waiting"> & {
  waitingRows: (env: ApprovalEnv, take: number) => Promise<Row[]>;
  entry: (env: ApprovalEnv, row: Row) => ApprovalEntry | null | Promise<ApprovalEntry | null>;
}): ApprovalKindSpec {
  const { waitingRows, entry, ...rest } = spec;
  return {
    ...rest,
    waiting: async (env, take) => {
      const rows = await waitingRows(env, take + 1);
      const entries = await Promise.all(rows.slice(0, take).map(async (row) => entry(env, row)));
      return { entries: entries.filter((found): found is ApprovalEntry => found !== null), more: rows.length > take };
    },
  };
}

export function vehicleTitle(vehicle: { year?: number; make?: string; model?: string } | null): string | undefined {
  if (!vehicle) return undefined;
  return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ") || undefined;
}
