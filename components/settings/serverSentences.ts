import { ConvexError } from "convex/values";
import { getErrorMessage } from "@/lib/errors";

/**
 * Three refusals of convex/orgSettings.ts have only an English sentence, and no code of their own to
 * translate by. They are known by how the sentence starts; CommissionRule.test.tsx fails when the
 * server's wording moves away from these.
 */
export const COMMISSIONS_UNPAID = "Settle completed sale commissions before switching to manual mode.";
export const COMMISSIONS_NEED_REVIEW =
  "Completed sale commission amounts need accounting review before changing the commission mode.";
export const CURRENCY_LOCKED = "The organization currency cannot be changed after financial records exist";

/** The refusal in our own words when it is a known one, or as it came. */
export function inOurWords(error: unknown, words: Readonly<Record<string, string>>): unknown {
  const said = getErrorMessage(error);
  const known = Object.keys(words).find((sentence) => said.startsWith(sentence));
  return known ? new ConvexError(words[known]) : error;
}
