import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { daysSinceLeadActivity, isStaleLead } from "@/lib/leads/staleLead";
import type { LeadStage } from "./LeadStage";

type ListRow = FunctionReturnType<typeof api.leads.list>["page"][number];
type Detail = FunctionReturnType<typeof api.leads.get>;
export type WaitingLeads = FunctionReturnType<typeof api.leadReplies.waiting>;
export type QuietLeads = FunctionReturnType<typeof api.dashboardShowroom.quietLeads>;
export type LostReason = NonNullable<Doc<"leads">["lostReason"]>;

export const LOST_REASONS = ["PRICE_TOO_HIGH", "BOUGHT_ELSEWHERE", "STOPPED_REPLYING", "CHANGED_MIND"] as const satisfies readonly LostReason[];
export const isLostReason = (value: string | undefined): value is LostReason => LOST_REASONS.some((one) => one === value);

/** A lead as both pages use it, whichever of the two reads it came from. */
export type Lead = Readonly<{
  id: Id<"leads">;
  customerId: Id<"customers">;
  /** Empty when the customer's record is gone. */
  name: string;
  phone?: string;
  email?: string;
  car: Readonly<{ id: Id<"vehicles">; name: string }> | null;
  seller: Readonly<{ id: Id<"users">; name: string }> | null;
  stage: LeadStage;
  source: string;
  note: string;
  addedAt: number;
  /** Last lead update or confirmed Ads contact. Inbox waiting times are separate. */
  workedAt: number;
  needsFirstCall?: boolean;
  lostReason?: LostReason;
  lostAt?: number;
}>;

const common = (lead: ListRow | Detail) => ({
  id: lead._id,
  customerId: lead.customerId,
  stage: lead.stage,
  source: lead.source,
  note: lead.notes ?? "",
  addedAt: lead._creationTime,
  // Keep the previous defaults while the backend rolls out.
  workedAt: lead.workedAt ?? lead.updatedAt ?? lead._creationTime,
  needsFirstCall: lead.needsFirstCall,
  lostReason: lead.lostReason,
  lostAt: lead.lostAt,
});

export function leadFromRow(row: ListRow): Lead {
  return {
    ...common(row),
    // What the server writes for a customer it cannot find.
    name: row.customerName === "Unknown" ? "" : row.customerName.trim(),
    phone: row.phone,
    email: row.email,
    car: row.vehicleId && row.vehicleSummary ? { id: row.vehicleId, name: row.vehicleSummary } : null,
    seller: row.assignedUserId ? { id: row.assignedUserId, name: row.assignedUserName ?? "" } : null,
  };
}

export function leadFromDetail(detail: Detail): Lead {
  const { customer, vehicle, assignedUser } = detail;
  return {
    ...common(detail),
    name: customer ? `${customer.firstName} ${customer.lastName}`.trim() : "",
    phone: customer?.phone,
    email: customer?.email,
    car: vehicle ? { id: vehicle._id, name: `${vehicle.year} ${vehicle.make} ${vehicle.model}` } : null,
    seller: assignedUser ? { id: assignedUser._id, name: assignedUser.name || assignedUser.email || "" } : null,
  };
}

export const isClosed = ({ stage }: Pick<Lead, "stage">) => stage === "WON" || stage === "LOST";
export const quietDays = (lead: Pick<Lead, "workedAt">, now: number) => daysSinceLeadActivity(lead.workedAt, now);
export const isQuiet = (lead: Pick<Lead, "stage" | "workedAt">, now: number) =>
  isStaleLead(lead, now);

/** Who still waits for an answer: since when, and whether that may be longer than what was read. */
export type Wait = Readonly<{ since: number; atLeast: boolean }>;

export const waitsByLead = (answer: WaitingLeads | null): ReadonlyMap<string, Wait> =>
  new Map(
    (answer?.leads ?? []).flatMap(({ leadId, waitingSince, capped }) =>
      waitingSince === null ? [] : [[leadId as string, { since: waitingSince, atLeast: capped }] as const],
    ),
  );

type Chat = WaitingLeads["leads"][number];
/** Nothing waits among the messages that were read, but older ones were not. */
const mayWait = ({ waitingSince, capped }: Chat) => waitingSince === null && capped;

/** Every chat was read far enough to say who waits. Only then is "none" an answer. */
export const waitsAreWhole = (answer: WaitingLeads | null): boolean => Boolean(answer?.complete) && !answer?.leads.some(mayWait);

/** The leads that surely do not wait: a chat that was not read, or not read far enough, is not one of them. */
export function surelyNotWaiting(answer: WaitingLeads | null): (leadId: string) => boolean {
  const chats = new Map((answer?.leads ?? []).map((chat) => [chat.leadId as string, chat]));
  return (leadId) => {
    const chat = chats.get(leadId);
    return chat ? chat.waitingSince === null && !chat.capped : Boolean(answer?.complete);
  };
}

const needsFirstCall = (lead: Lead) => lead.needsFirstCall ?? lead.stage === "NEW";

export type Place = "waiting" | "first" | "quiet" | "moving";

/** Where an open lead stands on the list. One who waits for us comes first, however quiet the record is. */
export function placeOf(lead: Lead, waits: ReadonlyMap<string, Wait>, now: number): Place {
  if (waits.has(lead.id)) return "waiting";
  if (isQuiet(lead, now)) return "quiet";
  return needsFirstCall(lead) ? "first" : "moving";
}

export function groupLeads(leads: readonly Lead[], waits: ReadonlyMap<string, Wait>, now: number) {
  const groups: Record<Place, Lead[]> = { waiting: [], first: [], quiet: [], moving: [] };
  for (const lead of leads) groups[placeOf(lead, waits, now)].push(lead);
  // Whoever has waited longest is first; those moving along, the latest first.
  groups.waiting.sort((a, b) => (waits.get(a.id)?.since ?? 0) - (waits.get(b.id)?.since ?? 0));
  groups.first.sort((a, b) => a.addedAt - b.addedAt);
  groups.quiet.sort((a, b) => a.workedAt - b.workedAt);
  groups.moving.sort((a, b) => b.workedAt - a.workedAt);
  return groups;
}

const HOUR_MS = 60 * 60 * 1000;

/** "3 hours", "2 days": how long ago something was. */
export function howLong(wording: Wording, since: number, now: number): string {
  const hours = Math.max(0, Math.floor((now - since) / HOUR_MS));
  if (hours < 1) return wording.t("ProspectUnderHour");
  if (hours < 24) return counted(wording, "ProspectHours", hours);
  return counted(wording, "ProspectDays", Math.floor(hours / 24));
}

/** The same for someone who waits: "at least 2 days" when older messages were not read. */
export function waitText(wording: Wording, { since, atLeast }: Wait, now: number): string {
  const time = howLong(wording, since, now);
  return atLeast ? interpolate(wording.t("ProspectAtLeast"), { time }) : time;
}

/** Keeps a stored name's own direction out of the sentence around it. */
export const isolated = (name: string) => `\u2068${name}\u2069`;

/** What the top of the list needs to know. `null` is "could not be read", never "none". */
export type ListFacts = Readonly<{
  waiting: { count: number; complete: boolean } | null;
  /** The one who has waited longest. No name until their row is loaded. */
  longest?: { wait: Wait; lead?: Lead };
  quiet: QuietLeads | null;
  /** New ones, never spoken to, among the rows loaded so far. */
  first: number;
  /** Every page of the list is loaded. */
  allRead: boolean;
  open: number;
  me: string;
}>;

export type ListHeadline = {
  turn?: string;
  calm?: boolean;
  sentence: string;
  values?: Record<string, string>;
  /** What was not checked, in words. */
  unsure?: string;
  main: "reply" | "first" | "quiet" | "retry" | "more" | null;
};

/** Whose turn it is and what is needed first. "Nothing is needed" is said only when everything was read whole. */
export function listHeadline(wording: Wording, now: number, facts: ListFacts): ListHeadline {
  const { t } = wording;
  const { waiting, longest, quiet, first, allRead, open, me } = facts;
  const unsure = !waiting ? t("ProspectNoMessages") : !waiting.complete ? t("ProspectSomeMessages") : undefined;

  if (waiting && waiting.count > 0 && longest) {
    const time = waitText(wording, longest.wait, now);
    const { lead } = longest;
    const whose = !lead ? "Any" : !lead.seller ? "None" : lead.seller.id === me ? "Me" : "Seller";
    const total = quiet?.complete ? quiet.activeCount : 0;
    const known = waiting.complete && total > waiting.count;
    return {
      turn: interpolate(t(`ProspectTurn${whose}`), {
        time,
        name: isolated(lead?.name || t("UnknownCustomer")),
        seller: isolated(lead?.seller?.name || t("Unknown")),
      }),
      sentence: counted(wording, known ? "ProspectHeadWaitingOf" : "ProspectHeadWaiting", waiting.count, { total }),
      unsure,
      main: "reply",
    };
  }
  // New ones may be on pages that are not loaded yet, so their number is a floor until all are.
  if (first > 0)
    return {
      turn: t("ProspectTurnFirst"),
      sentence: counted(wording, allRead ? "ProspectHeadFirst" : "ProspectHeadFirstFloor", first),
      unsure,
      main: "first",
    };
  if (quiet && quiet.quietCount > 0)
    return {
      turn: quiet.unassignedQuietCount > 0 ? counted(wording, "ProspectTurnNobody", quiet.unassignedQuietCount) : t("ProspectTurnQuiet"),
      sentence: counted(wording, quiet.complete ? "ProspectHeadQuiet" : "ProspectHeadQuietFloor", quiet.quietCount),
      unsure,
      main: "quiet",
    };
  if (!waiting) return { turn: t("ProspectTurnUnknown"), sentence: t("ProspectHeadUnknown"), unsure, main: "retry" };
  if (!quiet) return { turn: t("ProspectTurnUnknown"), sentence: t("ProspectHeadQuietUnknown"), unsure, main: "retry" };
  if (!allRead) return { sentence: t("ProspectHeadUnread"), unsure, main: "more" };
  if (!waiting.complete || !quiet.complete)
    return { turn: t("ProspectTurnUnknown"), sentence: t("ProspectHeadPartly"), unsure, main: null };
  if (open === 0) return { turn: t("ProspectTurnCalm"), calm: true, sentence: t("ProspectHeadNoneOpen"), main: null };
  return { turn: t("ProspectTurnCalm"), calm: true, sentence: counted(wording, "ProspectHeadCalm", open), main: null };
}

export type Situation = "won" | "lost" | "waiting" | "first" | "task" | "quiet" | "nocar" | "ok" | "unknown" | "unchecked";

/** What one lead's page puts first. */
export function situationOf({ lead, wait, messagesRead, tasksRead, taskDue, now }: Readonly<{
  lead: Lead;
  wait: Wait | null;
  /** The customer's messages were read. Without them nobody knows whether they wait. */
  messagesRead: boolean;
  /** Their tasks were read, or are not shown to this person at all. Until then one may be due. */
  tasksRead: boolean;
  /** An open task or appointment of this lead is due today or late. */
  taskDue: boolean;
  now: number;
}>): Situation {
  if (lead.stage === "WON") return "won";
  if (lead.stage === "LOST") return "lost";
  if (wait) return "waiting";
  if (taskDue) return "task";
  if (isQuiet(lead, now)) return "quiet";
  if (needsFirstCall(lead)) return "first";
  if (!lead.car) return "nocar";
  if (!messagesRead) return "unknown";
  return tasksRead ? "ok" : "unchecked";
}
