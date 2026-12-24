/**
 * What a command's refusal lists share (SCRUM-1206). A command takes the first entry of an ordered generator and throws
 * its error; a later query reads the entries. Only refusals are listed: anything else is thrown.
 */
import { ConvexError, type Value } from "convex/values";

export type Refusal<Code extends string> = { code: Code; error: ConvexError<Value> };

/** The refusal a throwing check makes, or `null` when it passes. Anything that is not a refusal propagates. */
export async function refusalError(check: () => unknown): Promise<ConvexError<Value> | null> {
  try {
    await check();
    return null;
  } catch (error) {
    if (error instanceof ConvexError) return error;
    throw error;
  }
}

/**
 * Stops at the first entry, so nothing after the refusing check is read. With no entry, hands back what the list
 * returned. A list may return `null` only after it has refused, so a `null` here is a broken list, not a refusal.
 */
export async function throwFirstRefusal<Facts>(
  refusals: AsyncGenerator<Refusal<string>, Facts | null>,
): Promise<Facts> {
  const first = await refusals.next();
  if (!first.done) throw first.value.error;
  if (first.value === null) throw new Error("A refusal list returned no facts and refused nothing.");
  return first.value;
}
