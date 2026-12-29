import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import type { Read } from "../front/useAccountingReads";
import { answerOf, useReportedFailure } from "./answers";
import { useDealership } from "./useDealership";

type Answers = { own: FunctionReturnType<typeof api.manualJournalCurrency.getManualJournalOrgCurrency> };

/**
 * The currency that the server gives to something new. Whoever may not read the settings gets it from a read that needs
 * `view:finance` only, and that takes the same row and the same default as the server's own commands. It is never
 * guessed from a box or a bank that is there already: the dealership may have changed its currency since.
 */
export function useOwnCurrency(orgId: Id<"organizations">): Read<string> {
  const { reading, currency } = useDealership();
  const { hasPermission } = usePermissions();
  const asks = !reading && currency === null && hasPermission(PERMISSIONS.VIEW_FINANCE);
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(asks ? { own: { query: api.manualJournalCurrency.getManualJournalOrgCurrency, args: { orgId } } } : {}),
    }),
    [orgId, asks],
  );
  const answers: Record<string, unknown> = useQueries(queries);
  useReportedFailure("accounting-currency", answers);
  if (reading) return { state: "loading" };
  if (currency !== null) return { state: "ready", data: currency };
  return answerOf<Answers, "own">(answers, "own", asks);
}
