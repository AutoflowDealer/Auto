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

/** `letGo` is the read being let go of. Each hook leaves it out of its requests until it is null again. */
function useAskAgain() {
  const [letGo, setLetGo] = useState<string | null>(null);
  const askAgain = useCallback((name: string) => {
    setLetGo(name);
    setTimeout(() => setLetGo(null), LET_GO_MS);
  }, []);
  return { letGo, askAgain };
}

/**
 * Several reads that may each fail on their own: `useQueries` hands a failure back where
 * `useQuery` throws it, so the rest of the page stands. Each hook calls `useQueries` itself, on requests
 * written out in place: the contract-skew check cannot follow a request map through a helper (SCRUM-711).
 */
function useAnswers(widget: string, answers: Record<string, unknown>, askAgain: (name: string) => void) {
  const failure = Object.values(answers).find((answer): answer is Error => answer instanceof Error && !isNotOnList(answer));
  useEffect(() => {
    if (failure) reportWidgetError(widget, failure);
  }, [widget, failure]);
  return function read<T>(name: string): Read<T> {
    const answer = answers[name];
    if (answer === undefined) return LOADING;
    return answer instanceof Error
      ? { state: "failed", error: answer, retry: () => askAgain(name) }
      : { state: "ready", data: answer as T };
  };
}

export const dataOf = <T>(read: Read<T> | undefined): T | null => (read?.state === "ready" ? read.data : null);

/** Who waits for an answer, and how many have gone quiet: both counted by the server over the whole list. */
export function useListReads(orgId: OrgId, now: number) {
  const [refreshKey, setRefreshKey] = useState<number>();
  const { letGo, askAgain } = useAskAgain();
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(letGo === "waiting" ? {} : { waiting: { query: api.leadReplies.waiting, args: { orgId } } }),
      ...(letGo === "quiet" ? {} : { quiet: { query: api.dashboardShowroom.quietLeads, args: { orgId, refreshKey } } }),
    }),
    [orgId, letGo, refreshKey],
  );
  const read = useAnswers("leads-attention", useQueries(queries), askAgain);
  const quiet = read<QuietLeads>("quiet");
  // Time alone doesn't invalidate Convex queries. Refresh only when a lead crosses the threshold.
  const next = dataOf(quiet)?.nextQuietAt;
  const minute = Math.floor(now / 60_000);
  const expired = next !== undefined && next <= now;
  if (expired && refreshKey !== minute) setRefreshKey(minute);
  return { waiting: read<WaitingLeads>("waiting"), quiet: expired ? LOADING : quiet };
}

export type LeadHistory = FunctionReturnType<typeof api.leadActivities.listForLead>;
export type LeadMessages = FunctionReturnType<typeof api.leads.customerMessages>;
export type LeadRelations = FunctionReturnType<typeof api.customers.getRelations>;

/** One lead and what belongs to it. Its history is kept, and readable, after it is removed. */
export function useOneLead(orgId: OrgId, leadId: Id<"leads">) {
  const { letGo, askAgain } = useAskAgain();
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(letGo === "lead" ? {} : { lead: { query: api.leads.get, args: { orgId, leadId } } }),
      ...(letGo === "messages" ? {} : { messages: { query: api.leads.customerMessages, args: { orgId, leadId } } }),
      ...(letGo === "history" ? {} : { history: { query: api.leadActivities.listForLead, args: { orgId, leadId } } }),
    }),
    [orgId, leadId, letGo],
  );
  const read = useAnswers("lead", useQueries(queries), askAgain);
  return {
    lead: read<FunctionReturnType<typeof api.leads.get>>("lead"),
    messages: read<LeadMessages>("messages"),
    history: read<LeadHistory>("history"),
  };
}

/** The customer's tasks and quotes, for someone who may see customers; and the sale of a lead that bought. */
export function useAroundLead(orgId: OrgId, { customerId, wonLeadId }: { customerId?: Id<"customers">; wonLeadId?: Id<"leads"> }) {
  const { letGo, askAgain } = useAskAgain();
  const queries = useMemo(
    (): RequestForQueries => ({
      ...(customerId && letGo !== "relations" ? { relations: { query: api.customers.getRelations, args: { orgId, customerId } } } : {}),
      ...(wonLeadId && letGo !== "sale" ? { sale: { query: api.leads.getLinkedSale, args: { orgId, leadId: wonLeadId } } } : {}),
    }),
    [orgId, customerId, wonLeadId, letGo],
  );
  const read = useAnswers("lead-around", useQueries(queries), askAgain);
  return {
    relations: customerId ? read<LeadRelations>("relations") : undefined,
    sale: wonLeadId ? read<FunctionReturnType<typeof api.leads.getLinkedSale>>("sale") : undefined,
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
  const { letGo, askAgain } = useAskAgain();
  const queries = useMemo(
    (): RequestForQueries =>
      activeOrgId && letGo === null ? { stages: { query: api.orgPipelineStages.list, args: { orgId: activeOrgId } } } : {},
    [activeOrgId, letGo],
  );
  const read = useAnswers("lead-stage-names", useQueries(queries), askAgain);
  // Names only: while they are missing, or cannot be read, the usual words stand in.
  const stages = dataOf(read<FunctionReturnType<typeof api.orgPipelineStages.list>>("stages"));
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
