import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

/**
 * A read the deal page can live without. `useQuery` throws a server error while rendering, which costs the whole page;
 * `useQueries` hands it back as a value (docs.convex.dev/client/react, "Dynamic queries"). The caller asks, with the
 * `api.*` path written in its own request map so the contract-skew check can follow it (see `useClosingReadiness`), and
 * this takes only what came back. A failed read has no data, exactly like one still loading, so nothing it guards
 * opens; `failed` is what the page says.
 */
export function useSideReadResult<Data>(
  result: Data | Error | undefined,
): Readonly<{ data: Data | undefined; failed: boolean }> {
  const error = result instanceof Error ? result : null;
  // Contained here, so it never reaches the error page that reports: say it once, never on the page.
  useEffect(() => {
    if (error) Sentry.captureException(error);
  }, [error]);
  return result instanceof Error ? { data: undefined, failed: true } : { data: result, failed: false };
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
