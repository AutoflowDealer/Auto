import { getCodedErrorMessage, getErrorMessage } from "@/lib/errors";

/** convex/customers.ts says these in English and without a code, so they are known by their words. */
const REFUSALS: readonly (readonly [words: RegExp, key: string])[] = [
  [/^A customer with phone /, "FolkNoSamePhone"],
  [/^A customer with email /, "FolkNoSameEmail"],
  [/associated leads/, "FolkNoLeads"],
  [/associated sales records/, "FolkNoSales"],
  [/held opening deposits/, "FolkNoDeposit"],
  [/^Customer not found/, "FolkNoGone"],
  [/^Rate limit exceeded/, "FolkNoTooFast"],
];

/** Why the server refused, in the reader's language. A reason it gives in no known form is not shown raw. */
export function customerRefusal(error: unknown, t: (key: string) => string): string {
  const coded = getCodedErrorMessage(error, t);
  if (coded) return coded;
  const said = getErrorMessage(error);
  const known = REFUSALS.find(([words]) => words.test(said));
  return t(known ? known[1] : "FolkNoOther");
}
