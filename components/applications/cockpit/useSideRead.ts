import { useEffect, useMemo } from "react";
import * as Sentry from "@sentry/nextjs";
import { useQueries, type RequestForQueries } from "convex/react";
import {
  getFunctionName,
  makeFunctionReference,
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
} from "convex/server";
import { convexToJson, jsonToConvex, type Value } from "convex/values";

/**
 * `useQuery` for a read the deal page can live without. `useQuery` throws a server error while rendering, which costs
 * the whole page; `useQueries` hands it back as a value (docs.convex.dev/client/react, "Dynamic queries").
 * A failed read has no data, exactly like one still loading, so nothing it guards opens; `failed` is what the page says.
 */
export function useSideRead<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip",
): Readonly<{ data: FunctionReturnType<Query> | undefined; failed: boolean }> {
  const name = getFunctionName(query);
  // The arguments as text: the same ones built again in a render must not start the read again.
  const asked = args === "skip" ? null : JSON.stringify(convexToJson(args as Value));
  const queries = useMemo((): RequestForQueries => {
    if (asked === null) return {};
    const again = jsonToConvex(JSON.parse(asked)) as Record<string, Value>;
    return { read: { query: makeFunctionReference<"query">(name), args: again } };
  }, [name, asked]);
  const read: FunctionReturnType<Query> | Error | undefined = useQueries(queries).read;
  const error = read instanceof Error ? read : null;
  // Contained here, so it never reaches the error page that reports: say it once, never on the page.
  useEffect(() => {
    if (error) Sentry.captureException(error);
  }, [error]);
  return error ? { data: undefined, failed: true } : { data: read, failed: false };
}

/** The deal page's side reads that failed, by the part of the page that says so. */
export type FailedReads = Readonly<{
  documents?: boolean;
  costs?: boolean;
  overview?: boolean;
  /** The names the cost and cash forms choose from. The costs themselves are there. */
  costNames?: boolean;
  finance?: boolean;
  /** What decides which of the deal's buttons are offered. */
  actions?: boolean;
}>;

/** What a bank picker is given when its list could not be read: no bank to choose, and a reason that is not "no bank". */
const UNREAD_BANKS = { banks: [], truncated: false, failed: true };

/** A bank list as the pickers take it: the list, `undefined` while it loads, or the list that could not be read. */
export function banksOf<Banks>({ data, failed }: Readonly<{ data: Banks | undefined; failed: boolean }>) {
  return failed ? UNREAD_BANKS : data;
}
