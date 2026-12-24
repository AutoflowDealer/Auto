import { useMemo } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useSideReadResult } from "./useSideReadResult";

type BankOptions = FunctionReturnType<typeof api.applications.listDisbursementBankOptions>;

/** The banks a financed receipt can reach. Read only while the confirmation is open for someone allowed to make it. */
export function useDisbursementBankOptions(
  enabled: boolean,
  orgId: Id<"organizations">,
  applicationId: Id<"financeApplications">,
) {
  const queries = useMemo((): RequestForQueries => {
    if (!enabled) return {};
    return { read: { query: api.applications.listDisbursementBankOptions, args: { orgId, applicationId } } };
  }, [enabled, orgId, applicationId]);
  const read: BankOptions | Error | undefined = useQueries(queries).read;
  const { data: disbursementBankOptions, failed: disbursementBanksFailed } = useSideReadResult(read);
  return { disbursementBankOptions, disbursementBanksFailed };
}
