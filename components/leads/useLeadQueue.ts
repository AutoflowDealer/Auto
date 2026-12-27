import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { usePaginatedQuery } from "convex/react";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useHighlightRow } from "@/hooks/useHighlightRow";
import { useStoredViewPreference } from "@/hooks/useStoredViewPreference";
import { useTableControls } from "@/hooks/useTableControls";
import type { OpenLeadDialog } from "./LeadDialogs";
import { leadSource } from "./leadDisplay";
import { groupLeads, isClosed, isQuiet, leadFromRow, waitsAreWhole, waitsByLead, type Lead } from "./leadView";
import { useLeadEditor, type CurrentLead, type LeadEditor } from "./useLeadEditor";
import { dataOf, useListReads, type LeadPage } from "./useLeadReads";

const PAGE_SIZE = 100;

export const SHOWS = ["all", "waiting", "new", "quiet", "nobody", "closing", "mine"] as const;
export type Show = (typeof SHOWS)[number];
/** What a `?scope=` link asks for. "won" opens the row of those who bought, under the list. */
const LINKED: Record<string, Show> = { new: "new", quiet: "quiet", closing: "closing" };

export const SORTS = ["turn", "newest", "oldest", "worked", "name", "stage", "seller"] as const;
export type Sort = (typeof SORTS)[number];
const VIEWS = ["table", "kanban"] as const;

/** Everything the list of leads knows and lets someone do. The server checks each change again. */
export function useLeadQueue(page: LeadPage) {
  const { orgId, access, said, openStages } = page;
  const { t, locale, now } = said;
  const router = useRouter();
  const params = useSearchParams();
  const forCustomer = params.get("customerId") as Id<"customers"> | null;
  const linkedLead = params.get("highlightId") as Id<"leads"> | null;
  const [scope] = useState(() => params.get("scope"));

  const reads = useListReads(orgId, now);
  const { results, status, loadMore } = usePaginatedQuery(api.leads.list, { orgId }, { initialNumItems: PAGE_SIZE });
  const loaded = useMemo(() => results.map(leadFromRow), [results]);
  const open = loaded.filter((lead) => !isClosed(lead));
  const allRead = status === "Exhausted";
  const waits = waitsByLead(dataOf(reads.waiting));

  const [view, setView] = useStoredViewPreference(`autoflow:${orgId}:lead-view`, "table", VIEWS);
  const [show, setShow] = useState<Show>(() => LINKED[scope ?? ""] ?? "all");
  const [stage, setStage] = useState("");
  const [source, setSource] = useState("");
  const [seller, setSeller] = useState("");
  const [sort, setSort] = useState<Sort>("turn");
  const narrowedBy = show !== "all" || stage !== "" || source !== "" || seller !== "";

  // Leads arrive newest first, so what a choice looks for, and whoever has waited longest, may be on the last pages.
  const waiterMissing = [...waits.keys()].some((id) => !loaded.some((lead) => lead.id === id));
  const { search, setSearch, rows: found = [], isAutoLoading } = useTableControls<Lead>({
    data: open,
    searchFields: (lead) => [lead.name, lead.phone, lead.email, lead.car?.name, lead.seller?.name, lead.source, leadSource(lead.source, locale)],
    pagination: {
      status,
      loadMore,
      batchSize: PAGE_SIZE,
      exhaustWhen: narrowedBy || sort !== "turn" || waiterMissing || open.length === 0,
    },
  });

  const shows: Record<Show, (lead: Lead) => boolean> = {
    all: () => true,
    waiting: (lead) => waits.has(lead.id),
    new: (lead) => lead.stage === "NEW",
    quiet: (lead) => isQuiet(lead, now),
    nobody: (lead) => !lead.seller,
    closing: (lead) => lead.stage === "NEGOTIATION" || lead.stage === "RESERVED",
    mine: (lead) => lead.seller?.id === access.me,
  };
  const orders: Record<Exclude<Sort, "turn">, (a: Lead, b: Lead) => number> = {
    newest: (a, b) => b.addedAt - a.addedAt,
    oldest: (a, b) => a.addedAt - b.addedAt,
    worked: (a, b) => b.workedAt - a.workedAt,
    name: (a, b) => a.name.localeCompare(b.name),
    stage: (a, b) => openStages.indexOf(a.stage) - openStages.indexOf(b.stage),
    seller: (a, b) => (a.seller?.name ?? "").localeCompare(b.seller?.name ?? ""),
  };
  const matching = found.filter(
    (lead) =>
      shows[show](lead) &&
      (!stage || lead.stage === stage) &&
      (!source || lead.source === source) &&
      (!seller || lead.seller?.id === seller),
  );
  const shown = sort === "turn" ? matching : [...matching].sort(orders[sort]);

  const [selecting, setSelecting] = useState(false);
  const [marked, setMarked] = useState<ReadonlySet<string>>(new Set());
  // Only what is on the page can be changed together: a row a filter hides is not in it.
  const selected = selecting ? shown.filter(({ id }) => marked.has(id)) : [];
  const toggle = (id: string) =>
    setMarked((before) => {
      const after = new Set(before);
      if (!after.delete(id)) after.add(id);
      return after;
    });

  const current: CurrentLead = (id) => loaded.find((lead) => lead.id === id) ?? (allRead ? null : undefined);
  const editor = useLeadEditor(page, current);
  /** Once saved, the marks are done with. When some were refused they stay, for another try. */
  function together<Value, Rest extends unknown[]>(change: (leads: readonly Lead[], value: Value, ...rest: Rest) => Promise<boolean>) {
    return async (leads: readonly Lead[], value: Value, ...rest: Rest) => {
      const saved = await change(leads, value, ...rest);
      if (saved && leads.length > 1) setMarked(new Set());
      return saved;
    };
  }
  const listEditor: LeadEditor = {
    ...editor,
    setStage: together(editor.setStage),
    give: together(editor.give),
    lose: together(editor.lose),
  };

  const [dialog, setDialog] = useState<OpenLeadDialog | null>(null);
  // Followed as it changes, so that a link used while this page is open opens the form too.
  const [asked, setAsked] = useState<string | null>(null);
  // A link never takes an open form away, and never puts a second customer into it.
  const [held, setHeld] = useState<string | null>(null);
  if (asked !== forCustomer) {
    setAsked(forCustomer);
    const wanted = access.create ? forCustomer : null;
    const already = dialog?.kind === "add" && dialog.customerId === wanted;
    setHeld(dialog && !already ? wanted : null);
    if (wanted && !dialog) setDialog({ kind: "add", customerId: wanted });
  }
  useEffect(() => {
    if (forCustomer) router.replace(`/${orgId}/leads`, { scroll: false });
  }, [forCustomer, orgId, router]);
  useEffect(() => {
    if (held) toast.warning(t("ProspectLinkHeld"));
  }, [held, t]);

  const highlighted = useHighlightRow({ rows: loaded, getId: ({ id }) => id, pagination: { status, loadMore, batchSize: PAGE_SIZE } });
  const allWaitsRead = waitsAreWhole(dataOf(reads.waiting));
  const reading = status === "LoadingFirstPage" || reads.waiting.state === "loading" || reads.quiet.state === "loading";

  return {
    page,
    reads,
    waits,
    status,
    loadMore: () => loadMore(PAGE_SIZE),
    loading: reading,
    allRead,
    open,
    groups: groupLeads(open, waits, now),
    allWaitsRead,
    /** How many of the open ones a choice would show. Only a whole list, and whole answers, give a number. */
    countOf: (one: Show) => (allRead && (one !== "waiting" || allWaitsRead) ? open.filter(shows[one]).length : null),
    shown,
    shownGroups: groupLeads(shown, waits, now),
    /** Pages that may hold a match are still arriving. */
    finding: isAutoLoading,
    narrowed: narrowedBy || search.trim() !== "",
    view,
    setView,
    search,
    setSearch,
    show,
    setShow,
    stage,
    setStage,
    source,
    setSource,
    seller,
    setSeller,
    sort,
    setSort,
    sources: [...new Set(open.map((lead) => lead.source).filter(Boolean))]
      .map((one) => [one, leadSource(one, locale)] as const)
      .sort((a, b) => a[1].localeCompare(b[1])),
    sellers: [...new Map(open.flatMap(({ seller: one }) => (one ? [[one.id as string, one.name || t("Unknown")] as const] : [])))],
    clear() {
      setSearch("");
      setShow("all");
      setStage("");
      setSource("");
      setSeller("");
    },
    selecting,
    setSelecting(on: boolean) {
      setMarked(new Set());
      setSelecting(on);
    },
    selected,
    toggle,
    selectAll: (on: boolean) => setMarked(new Set(on ? shown.map(({ id }) => id) : [])),
    editor: listEditor,
    current,
    dialog,
    setDialog,
    highlighted,
    /** A link named a lead that is not among the rows: it is closed, removed, or a choice hides it. */
    linkedElsewhere:
      linkedLead && !shown.some(({ id }) => id === linkedLead) && (allRead || loaded.some(({ id }) => id === linkedLead)) ? linkedLead : null,
    startWithBought: scope === "won",
  };
}

export type LeadQueue = ReturnType<typeof useLeadQueue>;
