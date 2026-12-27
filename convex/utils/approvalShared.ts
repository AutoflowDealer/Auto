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

/**
 * What a request says beyond who asked and when, waiting or answered.
 * An absent field is unknown or not for this person.
 */
export const requestDetails = {
  subject: v.optional(v.string()),
  requestType: v.optional(v.string()),
  customerName: v.optional(v.string()),
  customerId: v.optional(v.id("customers")),
  vehicleLabel: v.optional(v.string()),
  vehicleId: v.optional(v.id("vehicles")),
  applicationId: v.optional(v.id("financeApplications")),
  reason: v.optional(v.string()),
  /** Major units of `currency`: what is being asked for. */
  amount: v.optional(v.number()),
  currency: v.optional(v.string()),
  invoiceAmount: v.optional(v.number()),
  paidAmount: v.optional(v.number()),
  cashPrice: v.optional(v.boolean()),
  requestedProfit: v.optional(v.number()),
  minimumProfit: v.optional(v.number()),
  purchaseCost: v.optional(v.number()),
  expectedCash: v.optional(v.number()),
  countedCash: v.optional(v.number()),
  difference: v.optional(v.number()),
  newDueDate: v.optional(v.number()),
  promisedDate: v.optional(v.number()),
  businessDate: v.optional(v.number()),
  /** What exists on the row and was not given to this person, so a screen can say so. */
  withheld: v.optional(v.array(v.union(v.literal("PROFIT"), v.literal("COST"), v.literal("FIGURES")))),
};

export const approvalDetails = {
  ...requestDetails,
  /** The `expectedVersion` that confirming a no-cost closeout takes. */
  declarationVersion: v.optional(v.number()),
  /** Approving is refused right now (a pilot switch, the car is gone, no recorded currency). Refusing still works. */
  approvalBlocked: v.optional(v.boolean()),
  ownPriceRequest: v.optional(v.boolean()),
};
export type ApprovalDetails = ObjectType<typeof approvalDetails>;
type RequestDetails = ObjectType<typeof requestDetails>;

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

/** One answered request. `decisionNote` is what the person who answered wrote. */
export type DecidedEntry = {
  id: string;
  askedAt: number;
  askedBy?: Id<"users">;
  decidedAt: number;
  decidedBy?: Id<"users">;
  refused: boolean;
  details: () => Promise<RequestDetails & { decisionNote?: string }>;
};

/** Newest first. `through`: every request answered at or after it was read; null when nothing older is left. */
export type DecidedPage = { entries: DecidedEntry[]; through: number | null };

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
  /** A finance application of this dealership only. */
  application: (applicationId: Id<"financeApplications">) => Promise<Doc<"financeApplications"> | null>;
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
  /** Requests answered before `before`: about `take` of them, plus the rest of the last instant. */
  decided: (env: ApprovalEnv, before: number, take: number) => Promise<DecidedPage>;
};

export type Asked = Pick<ApprovalEntry, "id" | "askedAt" | "askedBy">;

/** Where a kind's answered requests are and what was answered. */
export type History<Row> = {
  /** Newest first, from the kind's index on the time of the answer. */
  rows: (env: ApprovalEnv, before: number) => AsyncIterable<Row>;
  at: (row: Row) => number | undefined;
  /** null: the row has a time and nobody answered a request. */
  answer: (row: Row) => { decidedBy?: Id<"users">; refused: boolean; note?: string } | null;
};

/** The answer of a row that keeps the decider and his note beside the status. */
export const decisionAnswer = (row: { status: string; decidedBy?: Id<"users">; decisionNotes?: string }) =>
  ({ decidedBy: row.decidedBy, refused: row.status === "REJECTED", note: row.decisionNotes });

/** Rows one kind reads for a page, not counting the rest of the last instant. */
export const DECIDED_SCAN = 200;

export function decidedReader<Row>(
  asked: (row: Row) => Asked,
  history: History<Row>,
  details: (env: ApprovalEnv, row: Row) => Promise<ApprovalDetails>,
): ApprovalKindSpec["decided"] {
  return async (env, before, take) => {
    const entries: DecidedEntry[] = [];
    let scanned = 0;
    let last: number | null = null;
    for await (const row of history.rows(env, before)) {
      const decidedAt = history.at(row);
      if (decidedAt === undefined) continue;
      // The next page starts below `through`, so an instant is never left half read.
      if (decidedAt !== last && (entries.length >= take || scanned >= DECIDED_SCAN)) return { entries, through: last };
      scanned += 1;
      last = decidedAt;
      const answer = history.answer(row);
      if (!answer) continue;
      entries.push({
        ...asked(row),
        decidedAt,
        decidedBy: answer.decidedBy,
        refused: answer.refused,
        details: async () => {
          // Nothing answered can still be decided.
          const { approvalBlocked: _blocked, ownPriceRequest: _own, declarationVersion: _version, ...shown } = await details(env, row);
          return { ...shown, decisionNote: answer.note };
        },
      });
    }
    return { entries, through: null };
  };
}

/** The usual kind: one row per request, waiting or answered. */
export function tableKind<Row>(spec: Omit<ApprovalKindSpec, "waiting" | "decided"> & {
  waitingRows: (env: ApprovalEnv, take: number) => Promise<Row[]>;
  asked: (row: Row) => Asked;
  /** Waiting only: whether it is left to someone else; `null` when the mutation would take neither answer. */
  gate?: (env: ApprovalEnv, row: Row) =>
    Pick<ApprovalEntry, "waitsForOther"> | null | Promise<Pick<ApprovalEntry, "waitsForOther"> | null>;
  details: (env: ApprovalEnv, row: Row) => Promise<ApprovalDetails>;
  history: History<Row> & { details?: (env: ApprovalEnv, row: Row) => Promise<ApprovalDetails> };
}): ApprovalKindSpec {
  const { waitingRows, asked, gate, details, history, ...rest } = spec;
  return {
    ...rest,
    waiting: async (env, take) => {
      const rows = await waitingRows(env, take + 1);
      const entries = await Promise.all(rows.slice(0, take).map(async (row): Promise<ApprovalEntry | null> => {
        const open = gate ? await gate(env, row) : {};
        return open && { ...asked(row), ...open, details: () => details(env, row) };
      }));
      return { entries: entries.filter((found): found is ApprovalEntry => found !== null), more: rows.length > take };
    },
    decided: decidedReader(asked, history, history.details ?? details),
  };
}

export function vehicleTitle(vehicle: { year?: number; make?: string; model?: string } | null): string | undefined {
  if (!vehicle) return undefined;
  return [vehicle.year, vehicle.make, vehicle.model].filter(Boolean).join(" ") || undefined;
}
