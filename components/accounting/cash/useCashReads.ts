import { useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Read } from "../front/useAccountingReads";
import { answerOf, askAgain, useReportedFailure } from "../page/answers";

type Answers = {
  /** Each bank's balance in the books, or why it cannot be said. */
  books: FunctionReturnType<typeof api.bankAccounts.listBookBalances>;
  accounts: FunctionReturnType<typeof api.bankAccounts.list>;
  /** The cash box, and the server's own totals. Null for someone who may not see them. */
  money: FunctionReturnType<typeof api.dashboardLiquidity.liquidity>;
  /** The first-day balances beside what was written for each bank. */
  opening: FunctionReturnType<typeof api.bankAccounts.openingReconciliation>;
  /** Banks whose first balance is still not in the books. */
  offers: FunctionReturnType<typeof api.bankAccounts.lateOpeningOffers>;
  boxes: FunctionReturnType<typeof api.cashDrawer.list>;
  transfers: FunctionReturnType<typeof api.bankTransfers.recent>;
};
export type ReadName = keyof Answers;
export type CashReads = { readonly [Name in ReadName]: Read<Answers[Name]> };
export type BookBalance = Answers["books"][number];
export type Account = Answers["accounts"][number];
export type Opening = Answers["opening"];
export type Offer = Answers["offers"][number];
export type Transfer = NonNullable<Answers["transfers"]>["transfers"][number];

type Asked = Readonly<{
  /** The late opening balances are asked for only by someone who may record one. */
  managesFinance: boolean;
  /** The page of transfers, undefined for the newest. */
  cursor: string | undefined;
}>;
type Front = { reads: CashReads; askAgain: (names: readonly ReadName[]) => void };

/** The page's reads. `useQueries` hands a failure back where `useQuery` throws it, so one that fails marks only its own part. */
export function useCashReads(orgId: Id<"organizations">, { managesFinance, cursor }: Asked): Front {
  const [letGo, setLetGo] = useState<readonly ReadName[]>([]);
  const queries = useMemo((): RequestForQueries => {
    const asks = (name: ReadName) => !letGo.includes(name);
    return {
      ...(asks("books") ? { books: { query: api.bankAccounts.listBookBalances, args: { orgId } } } : {}),
      ...(asks("accounts") ? { accounts: { query: api.bankAccounts.list, args: { orgId } } } : {}),
      // Asked without a time of ours: `books` is read at the server's present time, and two times would show the same
      // money in the box and in the bank.
      ...(asks("money") ? { money: { query: api.dashboardLiquidity.liquidity, args: { orgId } } } : {}),
      ...(asks("opening") ? { opening: { query: api.bankAccounts.openingReconciliation, args: { orgId } } } : {}),
      ...(managesFinance && asks("offers") ? { offers: { query: api.bankAccounts.lateOpeningOffers, args: { orgId } } } : {}),
      ...(asks("boxes") ? { boxes: { query: api.cashDrawer.list, args: { orgId } } } : {}),
      ...(asks("transfers") && cursor === undefined ? { transfers: { query: api.bankTransfers.recent, args: { orgId } } } : {}),
      ...(asks("transfers") && cursor !== undefined ? { transfers: { query: api.bankTransfers.recent, args: { orgId, cursor } } } : {}),
    };
  }, [orgId, managesFinance, cursor, letGo]);
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-cash", answers);
  const read = <Name extends ReadName>(name: Name, allowed = true) => answerOf<Answers, Name>(answers, name, allowed);
  return {
    reads: {
      books: read("books"),
      accounts: read("accounts"),
      money: read("money"),
      opening: read("opening"),
      offers: read("offers", managesFinance),
      boxes: read("boxes"),
      transfers: read("transfers"),
    },
    askAgain: (names) => askAgain(setLetGo, names),
  };
}
