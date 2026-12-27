import type { FunctionReturnType } from "convex/server";
import type { AccountingPart } from "@/components/accounting/accountingParts";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export type OrgId = Id<"organizations">;
export type Waiting = FunctionReturnType<typeof api.approvalFeed.waiting>;
/** One request, as the server gives it to this person. */
export type Request = Waiting["items"][number];
export type Kind = Request["kind"];
export type Decision = "APPROVED" | "REJECTED";
/** One page of the answered requests, the newest answer first. Its `olderThan` is the `before` of the next page. */
export type DecidedPage = FunctionReturnType<typeof api.approvalFeed.decided>;
export type Decided = DecidedPage["items"][number];

/** A read's answer, or what stands in for it. A failure is never an empty answer. */
export type Read<T> = { state: "loading" } | { state: "failed"; retry: () => void } | { state: "ready"; data: T };

/** One request. A no-cost declaration that was made again is another request. */
export const keyOf = ({ kind, id, declarationVersion }: Request): string => [kind, id, declarationVersion ?? ""].join(":");

/** Which pages a person may open, and in the last three which requests they decide here. */
export type Can = Readonly<{
  deals: boolean; cars: boolean; customers: boolean; money: boolean; payroll: boolean;
  requests: boolean; deposits: boolean; carChanges: boolean;
}>;

/** As the server gives out each kind (`permission` in convex/utils/approvalKindsSales.ts and approvalKindsMoney.ts). */
export function decidesKind(can: Can, kind: Kind): boolean {
  if (kind === "DEPOSIT") return can.deposits;
  if (kind === "VEHICLE_EDIT" || kind === "VEHICLE_STATUS") return can.carChanges;
  return can.requests;
}

/** These are decided on a page of their own; this one only says that they wait, and leads there. */
type Elsewhere = Readonly<{ path: `accounting/${AccountingPart}` | "payroll"; page: "accounting" | "payroll"; opens: keyof Can }>;
const ELSEWHERE: Partial<Record<Kind, Elsewhere>> = {
  CASH_DRAWER: { path: "accounting/drawer", page: "accounting", opens: "money" },
  MANUAL_JOURNAL: { path: "accounting/manual", page: "accounting", opens: "money" },
  PAYROLL: { path: "payroll", page: "payroll", opens: "payroll" },
};
export const elsewhereOf = (kind: Kind): Elsewhere | undefined => ELSEWHERE[kind];

/** The kinds with a list of their own, where the requests the feed cut can be reached. */
export type ListedKind = "REFUND" | "CASH_BALANCE" | "NO_COSTS";
const LISTED: ReadonlySet<Kind> = new Set<ListedKind>(["REFUND", "CASH_BALANCE", "NO_COSTS"]);
export const isListed = (kind: Kind): kind is ListedKind => LISTED.has(kind);

/** Refusing is not offered for a no-cost declaration: the cost is recorded in the deal instead. */
export const canRefuse = (kind: Kind): boolean => kind !== "NO_COSTS";

/** Those the server keeps a reason for. The others save the decision alone. */
export const keepsReason = (kind: Kind): boolean => kind === "DEPOSIT" || kind === "CASH_BALANCE";

/** Who and what a request is about, without any figure: what may still be said once it can no longer be seen. */
export function withoutFigures(item: Request): Request {
  const { kind, id, declarationVersion, askedAt, askedByName, customerName, vehicleLabel, waitsForOther } = item;
  return { kind, id, declarationVersion, askedAt, askedByName, customerName, vehicleLabel, waitsForOther };
}

/** Oldest first within each part, as the server gives them. */
export function sortRequests(items: readonly Request[], hidden: ReadonlySet<string>) {
  const shown = items.filter((item) => !hidden.has(keyOf(item)));
  const mine = shown.filter((item) => !item.waitsForOther);
  return {
    mine: [...mine.filter(({ kind }) => !ELSEWHERE[kind]), ...mine.filter(({ kind }) => ELSEWHERE[kind])],
    others: shown.filter((item) => item.waitsForOther),
  };
}
