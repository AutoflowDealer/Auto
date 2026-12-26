"use client";
import Link from "next/link";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { counted } from "@/components/dashboard/showroom/wording";
import { cn } from "@/lib/utils";
import { ClosedLeads } from "./ClosedLeads";
import { LeadDialogs } from "./LeadDialogs";
import { LeadTools, SelectedLeads } from "./LeadFilters";
import { LeadCard, LeadRow } from "./LeadRow";
import { LeadBones } from "./LeadBones";
import { LeadStatus, LIST_ID } from "./LeadStatus";
import type { Lead, Place } from "./leadView";
import { useLeadQueue, type LeadQueue } from "./useLeadQueue";
import { useLeadPage, type LeadPage } from "./useLeadReads";

const PLACES = ["waiting", "first", "quiet", "moving"] as const satisfies readonly Place[];

function Rows({ leads, q }: Readonly<{ leads: readonly Lead[]; q: LeadQueue }>) {
  const { orgId, said } = q.page;
  const marked = new Set(q.selected.map(({ id }) => id));
  return (
    <ul>
      {leads.map((lead) => (
        <LeadRow
          key={lead.id}
          lead={lead}
          said={said}
          orgId={orgId}
          waits={q.waits}
          highlighted={q.highlighted === lead.id}
          mark={q.selecting ? { on: marked.has(lead.id), toggle: () => q.toggle(lead.id) } : undefined}
        />
      ))}
    </ul>
  );
}

/** Whoever needs something first is on top. Another order is one plain list. */
function List({ q }: Readonly<{ q: LeadQueue }>) {
  const { access, said } = q.page;
  const { t } = said;
  if (q.sort !== "turn")
    return (
      <div className="border-t">
        <Rows leads={q.shown} q={q} />
      </div>
    );
  return PLACES.filter((place) => q.shownGroups[place].length > 0).map((place) => {
    const leads = q.shownGroups[place];
    const nobody = place === "quiet" ? leads.filter((lead) => !lead.seller) : [];
    return (
      <section key={place} aria-labelledby={`leads-${place}`}>
        <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 border-b pb-2 pt-6">
          <h3 id={`leads-${place}`} className="text-[1.0625rem] font-extrabold">
            {t(`ProspectGroup_${place}`)}
          </h3>
          <span className="text-[0.9375rem] text-muted-foreground">
            {leads.length}
            {nobody.length > 0 && ` · ${counted(said, "ProspectOfThemNobody", nobody.length)}`}
          </span>
          {nobody.length > 0 && access.edit && access.people && (
            <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "give", leads: nobody })} className={cn(outlineButton, "px-4")}>
              {counted(said, "ProspectShare", nobody.length)}
            </button>
          )}
        </div>
        <Rows leads={leads} q={q} />
      </section>
    );
  });
}

/** The same leads by stage, in as many columns as fit. Nothing scrolls sideways, and any stage can be folded. */
function Board({ q }: Readonly<{ q: LeadQueue }>) {
  const { orgId, access, said, openStages } = q.page;
  const { t, stageName } = said;
  const marked = new Set(q.selected.map(({ id }) => id));
  // A stage the dealership switched off is still shown while someone is in it.
  const stages = [...new Set([...openStages, ...q.shown.map(({ stage }) => stage)])];
  return (
    <div className="mt-5 grid items-start gap-3 @min-[620px]:grid-cols-2 @min-[940px]:grid-cols-3">
      {stages.map((stage) => {
        const leads = q.shown.filter((lead) => lead.stage === stage);
        return (
          <details key={stage} open className={cn(panel, "group min-w-0 p-3")}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-1 focus-visible:outline-2 focus-visible:outline-(--show-accent-text) [&::-webkit-details-marker]:hidden">
              <h3 className="font-extrabold">{stageName(stage)}</h3>
              <span className="text-muted-foreground">{leads.length}</span>
              <ChevronDown aria-hidden className="ms-auto size-5 text-muted-foreground group-open:rotate-180" />
            </summary>
            {leads.length > 0 ? (
              <ul className="mt-1 space-y-2">
                {leads.map((lead) => (
                  <LeadCard
                    key={lead.id}
                    lead={lead}
                    said={said}
                    orgId={orgId}
                    waits={q.waits}
                    highlighted={q.highlighted === lead.id}
                    mark={q.selecting ? { on: marked.has(lead.id), toggle: () => q.toggle(lead.id) } : undefined}
                    onMove={access.edit ? () => q.setDialog({ kind: "stage", leads: [lead] }) : undefined}
                  />
                ))}
              </ul>
            ) : (
              <p className="px-1 pb-1 text-sm text-muted-foreground">{t("ProspectStageEmpty")}</p>
            )}
          </details>
        );
      })}
    </div>
  );
}

function Inbox({ page }: Readonly<{ page: LeadPage }>) {
  const q = useLeadQueue(page);
  const { orgId, access, said } = page;
  const { t } = said;
  // The inbox is keyed by organization. Keep drafts mounted when only a count is refreshing.
  const [started, setStarted] = useState(false);
  if (!started) {
    if (q.loading) return <LeadBones />;
    setStarted(true);
  }
  const none = q.allRead && q.open.length === 0;
  // One main button on the page: this one only while nobody needs anything.
  const quiet = q.reads.quiet.state === "ready" ? q.reads.quiet.data.quietCount : 1;
  const calm = none || (q.allWaitsRead && q.waits.size === 0 && q.groups.first.length === 0 && quiet === 0 && q.allRead);
  const close = () => q.setDialog(null);
  return (
    <PageFrame className="space-y-6">
      <PageHead
        title={t("ProspectTitle")}
        note={t("ProspectIntro")}
        action={
          access.create && (
            <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "add" })} className={calm ? mainButton : outlineButton}>
              {t("ProspectAdd")}
            </button>
          )
        }
      />
      {q.loading ? (
        <output className={cn(panel, "block px-[18px] py-4")}>{t("ProspectLoading")}</output>
      ) : <LeadStatus q={q} />}
      {q.linkedElsewhere && (
        <p className={cn(panel, "px-[18px] py-4")}>
          {t("ProspectElsewhere")}{" "}
          <Link prefetch={false} href={`/${orgId}/leads/${q.linkedElsewhere}`} className="inline-flex min-h-6 items-center font-bold underline underline-offset-4">
            {t("ProspectOpenIt")}
          </Link>
        </p>
      )}
      {!none && (
        <section aria-labelledby={LIST_ID}>
          <h2 id={LIST_ID} tabIndex={-1} className="sr-only">
            {t("ProspectOpenList")}
          </h2>
          <LeadTools q={q} />
          {q.shown.length > 0 && (q.view === "kanban" ? <Board q={q} /> : <List q={q} />)}
          <SelectedLeads q={q} />
          {!q.finding && !q.allRead && (
            <>
              <p className="mt-4 text-muted-foreground">{t("ProspectNotAllRead")}</p>
              <button type="button" disabled={q.status !== "CanLoadMore"} onClick={q.loadMore} className={cn(outlineButton, "mt-2 w-full")}>
                {t("WorkMore")}
              </button>
            </>
          )}
        </section>
      )}
      <ClosedLeads q={q} />
      {q.dialog && <LeadDialogs dialog={q.dialog} page={page} editor={q.editor} current={q.current} onClose={close} />}
    </PageFrame>
  );
}

/** The leads: whose turn it is, who has waited longest, and everyone who asked and has not bought yet. */
export function LeadInbox() {
  const page = useLeadPage();
  return page ? <Inbox key={page.orgId} page={page} /> : <LeadBones />;
}
