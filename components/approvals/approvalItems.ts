import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

export type OrgId = Id<"organizations">;
export type Waiting = FunctionReturnType<typeof api.approvalFeed.waiting>;
/** One request, as the server gives it to this person. */
export type Request = Waiting["items"][number];
export type Kind = Request["kind"];
export type Decision = "APPROVED" | "REJECTED";

/** A read's answer, or what stands in for it. A failure is never an empty answer. */
export type Read<T> = { state: "loading" } | { state: "failed"; retry: () => void } | { state: "ready"; data: T };

/** One request. A no-cost declaration that was made again is another request. */
export const keyOf = ({ kind, id, declarationVersion }: Request): string => [kind, id, declarationVersion ?? ""].join(":");

/** These are decided on a page of their own; this one only says that they wait, and leads there. */
const ELSEWHERE: Partial<Record<Kind, string>> = {
  CASH_DRAWER: "accounting?section=receivables",
  MANUAL_JOURNAL: "accounting?section=journal",
  PAYROLL: "payroll",
};
export const elsewhereHref = (orgId: OrgId, kind: Kind): string | null =>
  ELSEWHERE[kind] === undefined ? null : `/${orgId}/${ELSEWHERE[kind]}`;

/** Refusing is not offered for a no-cost declaration: the cost is recorded in the deal instead. */
export const canRefuse = (kind: Kind): boolean => kind !== "NO_COSTS";

/** Those the server keeps a reason for. The others save the decision alone. */
export const keepsReason = (kind: Kind): boolean => kind === "DEPOSIT" || kind === "CASH_BALANCE";

/** Oldest first within each part, as the server gives them. */
export function sortRequests(items: readonly Request[], hidden: ReadonlySet<string>) {
  const shown = items.filter((item) => !hidden.has(keyOf(item)));
  const mine = shown.filter((item) => !item.waitsForOther);
  return {
    mine: [...mine.filter(({ kind }) => !ELSEWHERE[kind]), ...mine.filter(({ kind }) => ELSEWHERE[kind])],
    others: shown.filter((item) => item.waitsForOther),
  };
}
