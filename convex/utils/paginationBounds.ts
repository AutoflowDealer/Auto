import type { PaginationOptions } from "convex/server";

/**
 * Clamp a caller-supplied count to 1..max. `v.number()` accepts NaN, which would slip through
 * `Math.min`/`Math.max` unchanged, so NaN falls back to `max` (the bounded default) instead.
 */
export function boundedCount(value: number, max: number): number {
  return Number.isNaN(value) ? max : Math.min(Math.max(Math.floor(value), 1), max);
}

/**
 * The page options a public query may hand to `paginate()`. The caller supplies them, and a
 * caller's `endCursor` sets how many rows one call reads whatever `numItems` says, so the server
 * also caps `maximumRowsRead`; a longer range comes back `SplitRequired`, which
 * `usePaginatedQuery` handles. A caller can lower either bound and never raise it.
 * https://docs.convex.dev/api/interfaces/server.PaginationOptions
 */
export function boundedPageOptions(options: PaginationOptions, max: number) {
  return {
    ...options,
    numItems: boundedCount(options.numItems, max),
    maximumRowsRead: boundedCount(options.maximumRowsRead ?? max, max),
  };
}
