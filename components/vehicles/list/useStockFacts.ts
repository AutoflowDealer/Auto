import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { FACTS_AT_ONCE } from "./lotView";

/** Splits the ids into requests the server accepts. */
export function chunkIds(ids: readonly string[], size = FACTS_AT_ONCE): string[][] {
  const unique = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let start = 0; start < unique.length; start += size) chunks.push(unique.slice(start, start + size));
  return chunks;
}

/**
 * The server's facts about these cars, asked for in lots of at most 100. Each answer stands beside the ids it
 * was asked about, so that a lot that fails can be told from one that is still on its way.
 *
 * The query map is written out here, at the call: the contract check follows it only in this form.
 */
export function useStockFacts(orgId: Id<"organizations">, ids: readonly string[], refreshKey: number) {
  const idsKey = ids.join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by content, not array identity
  const chunks = useMemo(() => chunkIds(ids), [idsKey]);
  const queries = useMemo(
    (): RequestForQueries =>
      Object.fromEntries(
        chunks.map((chunk, index) => [
          `rows${index}`,
          { query: api.vehicleStock.rows, args: { orgId, vehicleIds: chunk as Id<"vehicles">[], refreshKey } },
        ]),
      ),
    [orgId, chunks, refreshKey],
  );
  const results = useQueries(queries);
  return chunks.map((asked, index) => ({ asked, answer: results[`rows${index}`] as unknown }));
}
