import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useNow } from "@/components/page-kit/When";
import { useOrg } from "@/components/providers/OrgProvider";
import { useTimeZoneAlone } from "@/components/tasks/useTaskReads";
import { usePermissions } from "@/hooks/use-permissions";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { getErrorMessage } from "@/lib/errors";
import { translatePipelineStageLabel } from "@/lib/i18n/defaultLabels";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS as P } from "@/lib/permissions";
import type { LeadStage } from "./LeadStage";
import type { QuietLeads, WaitingLeads } from "./leadView";

type OrgId = Id<"organizations">;

/** A read's answer, or what stands in for it. A failure is never an empty answer. */
export type Read<T> =
  | { state: "loading" }
  | { state: "failed"; error: Error; retry: () => void }
  | { state: "ready"; data: T };

/** What the server says about a lead that is not on the list: removed, or never this dealership's. */
const NOT_ON_LIST = "Lead not found in this organization.";
export const isNotOnList = (error: Error) => getErrorMessage(error) === NOT_ON_LIST;

const LOADING = { state: "loading" } as const;
/** Convex keeps a failure while anything subscribes, so a read is asked again by letting go of it for one turn. */
const LET_GO_MS = 50;

/**
 * Several reads that may each fail on their own: `useQueries` hands a failure back where
 * `useQuery` throws it, so the rest of the page stands. `queries` must keep its identity.
 */
function useReads<T extends Record<string, unknown>>(widget: string, queries: RequestForQueries): { [K in keyof T]: Read<T[K]> } {
  const [letGo, setLetGo] = useState<string | null>(null);
  const asked = useMemo(() => {
    if (letGo === null) return queries;
    return Object.fromEntries(Object.entries(queries).filter(([name]) => name !== letGo));
  }, [queries, letGo]);
  const answers: Record<string, unknown> = useQueries(asked);
  const failures = Object.values(answers).filter((answer): answer is Error => answer instanceof Error && !isNotOnList(answer));
  const [failure] = failures;
  useEffect(() => {
    if (failure) reportWidgetError(widget, failure);
  }, [widget, failure]);
  const retry = useCallback((name: string) => {
    setLetGo(name);
    setTimeout(() => setLetGo(null), LET_GO_MS);
  }, []);
  const read = (name: string): Read<unknown> => {
    const answer = answers[name];
    if (answer === undefined) return LOADING;
    return answer instanceof Error
      ? { state: "failed", error: answer, retry: () => retry(name) }
      : { state: "ready", data: answer };
  };
  return Object.fromEntries(Object.keys(queries).map((name) => [name, read(name)])) as { [K in keyof T]: Read<T[K]> };
}

export const dataOf = <T>(read: Read<T> | undefined): T | null => (read?.state === "ready" ? read.data : null);

/** Who waits for an answer, and how many have gone quiet: both counted by the server over the whole list. */
export function useListReads(orgId: OrgId) {
  const queries = useMemo(
    (): RequestForQueries => ({
      waiting: { query: api.leadReplies.waiting, args: { orgId } },
      quiet: { query: api.dashboardShowroom.quietLeads, args: { orgId } },
    }),
    [orgId],
  );
  return useReads<{ waiting: WaitingLeads; quiet: QuietLeads }>("leads-attention", queries);
}

export type LeadHistory = FunctionReturnType<typeof api.leadActivities.listForLead>;
export type LeadMessages = FunctionReturnType<typeof api.leads.customerMessages>;
export type LeadRelations = FunctionReturnType<typeof api.customers.getRelations>;

/** One lead and what belongs to it. Its history is kept, and readable, after it is removed. */
export function useOneLead(orgId: OrgId, leadId: Id<"leads">) {
  const queries = useMemo(
    (): RequestForQueries => ({
      lead: { query: api.leads.get, args: { orgId, leadId } },
      messages: { query: api.leads.customerMessages, args: { orgId, leadId } },
      history: { query: api.leadActivities.listForLead, args: { orgId, leadId } },
    }),
    [orgId, leadId],
  );
  return useReads<{ lead: FunctionReturnType<typeof api.leads.get>; messages: LeadMessages; history: LeadHistory }>("lead", queries);
}

/** The customer's tasks and quotes, for someone who may see customers; and the sale of a lead that bought. */
export function useAroundLead(orgId: OrgId, { customerId, wonLeadId }: { customerId?: Id<"customers">; wonLeadId?: Id<"leads"> }) {
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(customerId && { relations: { query: api.customers.getRelations, args: { orgId, customerId } } }),
      ...(wonLeadId && { sale: { query: api.leads.getLinkedSale, args: { orgId, leadId: wonLeadId } } }),
    }),
    [orgId, customerId, wonLeadId],
  );
  return useReads<{ relations?: LeadRelations; sale?: FunctionReturnType<typeof api.leads.getLinkedSale> }>("lead-around", queries) as {
    relations?: Read<LeadRelations>;
    sale?: Read<FunctionReturnType<typeof api.leads.getLinkedSale>>;
  };
}

/** What a person may do with leads. Each is checked again by the server. */
export type LeadAccess = Readonly<{
  me: Id<"users">;
  create: boolean;
  edit: boolean;
  remove: boolean;
  people: boolean;
  customers: boolean;
  addCustomers: boolean;
  cars: boolean;
  sales: boolean;
  sell: boolean;
  seeTasks: boolean;
  addTasks: boolean;
}>;

/** The words, the present, and what the dealership calls its stages. */
export type LeadSaid = Wording & Readonly<{ now: number; stageName: (stage: LeadStage) => string }>;

export type LeadPage = Readonly<{
  orgId: OrgId;
  access: LeadAccess;
  said: LeadSaid;
  /** Stages a lead may be moved to by hand, in order. "Bought" follows from the sale, "did not buy" takes a reason. */
  openStages: readonly LeadStage[];
}>;

const OPEN_STAGES = ["NEW", "CONTACTED", "INTERESTED", "TEST_DRIVE", "NEGOTIATION", "RESERVED"] as const satisfies readonly LeadStage[];
/** A label the dealership never changed has an Arabic text of its own; one it typed itself comes back as it is. */
const isOwnLabel = (label: string) => translatePipelineStageLabel(label, "ar") === label;

/** What both pages start from. Null until it is known who is looking. */
export function useLeadPage(): LeadPage | null {
  const { activeOrgId } = useOrg();
  const { membership, hasPermission } = usePermissions();
  const { t, locale } = useLanguage();
  const now = useNow();
  const queries = useMemo(
    (): RequestForQueries => (activeOrgId ? { stages: { query: api.orgPipelineStages.list, args: { orgId: activeOrgId } } } : {}),
    [activeOrgId],
  );
  // Names only: while they are missing, or cannot be read, the usual words stand in.
  const stages = dataOf(useReads<{ stages: FunctionReturnType<typeof api.orgPipelineStages.list> }>("lead-stage-names", queries).stages);
  if (!activeOrgId || !membership) return null;
  const rowOf = (stage: LeadStage) => stages?.find(({ stageKey }) => stageKey === stage);
  const sells = hasPermission(P.CREATE_SALES) || hasPermission(P.CREATE_SALES_REQUEST);
  return {
    orgId: activeOrgId,
    access: {
      me: membership.userId,
      create: hasPermission(P.CREATE_LEADS),
      edit: hasPermission(P.EDIT_LEADS),
      remove: hasPermission(P.DELETE_LEADS),
      people: hasPermission(P.VIEW_USERS),
      customers: hasPermission(P.VIEW_CUSTOMERS),
      addCustomers: hasPermission(P.CREATE_CUSTOMERS),
      cars: hasPermission(P.VIEW_VEHICLES),
      sales: hasPermission(P.VIEW_SALES),
      sell: hasPermission(P.VIEW_SALES) && sells,
      seeTasks: hasPermission(P.VIEW_TASKS),
      addTasks: hasPermission(P.CREATE_TASKS),
    },
    said: {
      t,
      locale,
      now,
      stageName: (stage) => {
        const label = rowOf(stage)?.label.trim();
        return label && isOwnLabel(label) ? label : t(`ProspectStage_${stage}`);
      },
    },
    openStages: OPEN_STAGES.filter((stage) => rowOf(stage)?.isActive !== false),
  };
}

/** The dealership's clock: its settings, or another read for someone who may not see those. Null until it is known. */
export function useDealerClock({ orgId, access }: Pick<LeadPage, "orgId" | "access">): string | null {
  const settings = useOrgSettings();
  const alone = useTimeZoneAlone(orgId, access.me, settings === null && access.seeTasks);
  return settings ? resolveOrgTimeZone(settings.timezone) : alone;
}
