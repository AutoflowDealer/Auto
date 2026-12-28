/** What the page says, from what was read. */
import type { Id } from "@/convex/_generated/dataModel";
import { dayOf } from "../drawer/drawerView";
import type { Minor } from "../page/minorMoney";
import { dayText, type Said } from "../page/said";
import type { Candidate, MatchReads, StatementLine } from "./useMatchReads";

export type Bank = Readonly<{ id: Id<"bankAccounts">; name: string; currency: string }>;
/** What the server found for a line, or why that cannot be said. */
export type Found = readonly Candidate[] | "reading" | "unread";
export type LeftLine = Readonly<{ line: StatementLine; found: Found }>;
export type MatchView =
  | Readonly<{ state: "loading" | "failed" | "noBank" }>
  | Readonly<{ state: "empty"; bank: Bank }>
  | Readonly<{
      state: "ready";
      bank: Bank;
      left: readonly LeftLine[];
      matched: readonly StatementLine[];
      skipped: readonly StatementLine[];
      all: number;
    }>;

/** The account to match on, or null when none is chosen or it is not known yet. */
export function bankOf(chosen: MatchReads["chosen"]): Bank | null {
  if (chosen.state !== "ready" || !chosen.data?.bankAccountId || !chosen.data.currency) return null;
  const { bankAccountId: id, name, currency } = chosen.data;
  return { id, name: name ?? "", currency };
}

export function foundFor(found: MatchReads["found"], id: Id<"bankStatementLines">): Found {
  if (found.state === "failed") return "unread";
  if (found.state !== "ready") return "reading";
  // A line the server did not answer for was not looked for: that is not the same as finding nothing.
  return found.data.find(({ statementLineId }) => statementLineId === id)?.candidates ?? "unread";
}

export function matchView({ chosen, lines, found }: Omit<MatchReads, "refund">): MatchView {
  if (chosen.state === "failed" || lines.state === "failed") return { state: "failed" };
  if (chosen.state !== "ready") return { state: "loading" };
  const bank = bankOf(chosen);
  if (!bank) return { state: "noBank" };
  if (lines.state !== "ready") return { state: "loading" };
  const all = lines.data;
  if (all.length === 0) return { state: "empty", bank };
  return {
    state: "ready",
    bank,
    left: all.filter(({ status }) => status === "UNMATCHED").map((line) => ({ line, found: foundFor(found, line._id) })),
    matched: all.filter(({ status }) => status === "MATCHED"),
    skipped: all.filter(({ status }) => status === "IGNORED"),
    all: all.length,
  };
}

/**
 * The most movements the server returns for one line, so this many can mean more: `candidates: scored.slice(0, 5)` in
 * `suggestMatches`, convex/bankReconciliation.ts:172.
 */
export const MOST_FOUND = 5;

/** The first line that has something to be matched with. */
export const nextOf = (left: readonly LeftLine[]) => left.find(({ found }) => Array.isArray(found) && found.length > 0);

/** The day of a moment where the dealership is. */
export const dayAt = (said: Said, at: number) => dayText(said, dayOf(said, at));
export const nameOf = ({ t }: Said, { description }: Pick<StatementLine, "description">) => description.trim() || t("MatchNoText");
export const memoOf = ({ t }: Said, { memo }: Candidate) => memo.trim() || t("MatchNoMemo");
export const amountOf = ({ currency }: Bank, { amountMinor }: Pick<StatementLine, "amountMinor">): Minor => ({ minor: amountMinor, currency });
