import type { ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { dayText, timeText } from "@/components/tasks/taskWords";
import { counted } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateWorkflowStatus } from "@/lib/i18n/statusLabels";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { LeadActivityTrail } from "./LeadActivityTrail";
import { LeadContactPanel } from "./LeadContactPanel";
import { CustomerMessageList } from "./LeadCustomerMessages";
import { leadDate } from "./leadDates";
import { saleHref, Steps, type LeadContext, type LeadTask } from "./LeadNow";
import { LeadPriceSheet } from "./LeadPriceSheet";
import { isClosed } from "./leadView";
import { isSocial } from "./LeadStage";
import type { LeadHistory, LeadMessages, LeadRelations, LeadSaid, Read } from "./useLeadReads";
import { WorkspaceReply } from "./WorkspaceReply";

type Detail = FunctionReturnType<typeof api.leads.get>;
type Quote = LeadRelations["quotes"][number];

/** What was read, or that it is coming, or that it could not be read, with another try. */
function Loaded<T>({ read, said: { t }, children }: Readonly<{ read: Read<T>; said: LeadSaid; children: (data: T) => ReactNode }>) {
  if (read.state === "ready") return children(read.data);
  if (read.state === "loading")
    return (
      <div role="status">
        <span className="sr-only">{t("ProspectLoading")}</span>
        <div aria-hidden className={cn(skeletonBar, "h-6 w-1/2")} />
      </div>
    );
  return (
    <div role="alert">
      <p className="font-bold">{t("ProspectPartFailed")}</p>
      <button type="button" onClick={read.retry} className={cn(outlineButton, "mt-3")}>
        {t("WorkRetry")}
      </button>
    </div>
  );
}

/** The server sends this many of the latest steps (MAX_TIMELINE_ROWS in convex/leadActivities.ts), so older notes may exist. */
const HISTORY_STEPS = 200;

/** The short answer beside a row's name, once it is known. */
const short = <T,>(read: Read<T> | undefined, said: LeadSaid, text: (data: T) => string) =>
  read?.state === "ready" ? text(read.data) : read?.state === "failed" ? said.t("ProspectCouldNotCheck") : "";

function Tasks({ tasks, context }: Readonly<{ tasks: readonly LeadTask[]; context: LeadContext }>) {
  const { clock, page } = context;
  const { t, now } = page.said;
  if (tasks.length === 0) return <p>{t("ProspectNoTasks")}</p>;
  return (
    <ul>
      {tasks.map((task) => (
        <li key={task._id} className="border-t py-3 first:border-t-0">
          <p className="font-bold">
            <bdi>{task.title}</bdi>
          </p>
          <p className="text-sm text-muted-foreground">
            {[dayText(clock, task.dueDate), timeText(clock, task.dueDate), task.assignedUserName].filter(Boolean).join(" · ")} ·{" "}
            {task.status === "PENDING" && task.dueDate < now ? (
              <b className="text-(--show-accent-text)">{t("WorkLate")}</b>
            ) : (
              translateWorkflowStatus(task.status, t)
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}

function Quotes({ quotes, said: { t, locale } }: Readonly<{ quotes: readonly Quote[]; said: LeadSaid }>) {
  if (quotes.length === 0) return <p>{t("ProspectNoQuotes")}</p>;
  return (
    <ul>
      {quotes.map((quote) => {
        const amount = quote.totalFinancedAmount ?? quote.vehiclePrice;
        return (
          <li key={quote._id} className="border-t py-3 first:border-t-0">
            <p className="font-bold">
              <bdi>{quote.vehicleDesc}</bdi>
            </p>
            <p className="text-sm text-muted-foreground">
              {amount != null && (
                <>
                  <bdi dir="ltr">{formatMoneyDisplay(amount, "JOD", locale)}</bdi> ·{" "}
                </>
              )}
              {translateWorkflowStatus(quote.status, t)} · {leadDate(quote.createdAt, locale)}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

/** Everything that is not needed to know what to do now, each part closed behind its short answer. */
export function LeadDetails({ context, detail, messages, history, relations }: Readonly<{
  context: LeadContext;
  detail: Detail;
  messages: Read<LeadMessages>;
  history: Read<LeadHistory>;
  /** Absent for someone who may not see customers. */
  relations?: Read<LeadRelations>;
}>) {
  const { page, lead, open } = context;
  const { orgId, access, said } = page;
  const { t, stageName, locale } = said;
  const over = isClosed(lead);
  const ofLead = <T extends { leadId?: string }>(rows: readonly T[]) => rows.filter(({ leadId }) => leadId === lead.id);
  const tasksOf = (data: LeadRelations) => ofLead(data.tasks).sort((a, b) => Number(b.status === "PENDING") - Number(a.status === "PENDING") || a.dueDate - b.dueDate);
  const notesOf = (data: LeadHistory) => data.filter(({ action }) => action === "NOTE");
  const wrote = isSocial(lead.source) || (messages.state === "ready" && messages.data.total > 0);
  const sell = over ? null : saleHref(page, lead);

  return (
    <ClosedRows>
      {(wrote || messages.state === "failed") && (
        <ClosedRow
          keepOnceOpened
          title={t("ProspectChat")}
          summary={short(messages, said, ({ total, waitingCount }) =>
            waitingCount > 0 ? counted(said, "ProspectUnanswered", waitingCount) : total > 0 ? t("ProspectAllAnswered") : t("ProspectNoText"),
          )}
        >
          <Loaded read={messages} said={said}>
            {(data) => <CustomerMessageList data={data} said={said} />}
          </Loaded>
          <Steps steps={[{ label: t("ProspectOpenChat"), dialog: { kind: "chat", lead } }]} open={open} />
          {access.edit && (
            <LoadBoundary failed={t("ProspectReplyFailed")}>
              <WorkspaceReply orgId={orgId} customerId={lead.customerId} recipient={lead.name} canEdit={access.edit} />
            </LoadBoundary>
          )}
        </ClosedRow>
      )}
      <ClosedRow title={t("ProspectHowFar")} summary={stageName(lead.stage)}>
        <p>{t("ProspectHowFarNote")}</p>
        {!over && access.edit && (
          <Steps
            steps={[
              { label: t("ProspectMove"), dialog: { kind: "stage", leads: [lead] } },
              { label: t("ProspectWillNotBuy"), dialog: { kind: "lost", leads: [lead] } },
            ]}
            open={open}
          />
        )}
      </ClosedRow>
      <ClosedRow
        title={t("ProspectTasks")}
        summary={
          relations
            ? short(relations, said, (data) => {
                const waiting = ofLead(data.tasks).filter(({ status }) => status === "PENDING").length;
                return waiting > 0 ? counted(said, "WorkTasks", waiting) : t("ProspectNoTasks");
              })
            : t("ProspectTasksHidden")
        }
      >
        {relations && (
          <Loaded read={relations} said={said}>
            {(data) => <Tasks tasks={tasksOf(data)} context={context} />}
          </Loaded>
        )}
        {!over && access.addTasks && (
          <Steps
            steps={[
              { label: t("WorkNew"), dialog: { kind: "task", lead } },
              { label: t("ProspectBookDrive"), dialog: { kind: "drive", lead } },
            ]}
            open={open}
          />
        )}
      </ClosedRow>
      <ClosedRow
        title={t("ProspectQuotes")}
        summary={
          relations
            ? short(relations, said, (data) => {
                const count = ofLead(data.quotes).length;
                return count > 0 ? counted(said, "ProspectQuoteCount", count) : t("ProspectNoQuotes");
              })
            : t("ProspectTasksHidden")
        }
      >
        {relations && (
          <Loaded read={relations} said={said}>
            {(data) => <Quotes quotes={ofLead(data.quotes)} said={said} />}
          </Loaded>
        )}
        <p className="text-muted-foreground">{t("ProspectSheetNote")}</p>
        <div className="flex flex-wrap gap-2.5">
          <Steps steps={[sell && { label: t("ProspectStartSale"), href: sell }]} open={open} />
          <LoadBoundary failed={t("ProspectSheetFailed")}>
            <LeadPriceSheet page={page} lead={lead} price={detail.vehicle?.sellingPrice ?? null} />
          </LoadBoundary>
        </div>
      </ClosedRow>
      <ClosedRow
        title={t("ProspectNotes")}
        summary={short(history, said, (data) => {
          const count = notesOf(data).length;
          const notes = counted(said, "ProspectNoteCount", count);
          if (data.length < HISTORY_STEPS) return count > 0 ? notes : t("ProspectNoNotes");
          return interpolate(t(count > 0 ? "ProspectLatestNotes" : "ProspectNoLatestNotes"), { n: HISTORY_STEPS, notes });
        })}
      >
        <p className="text-muted-foreground">{t("ProspectNotesNote")}</p>
        <Loaded read={history} said={said}>
          {(data) =>
            notesOf(data).length > 0 && (
              <ul>
                {notesOf(data).map((entry) => (
                  <li key={entry._id} className="border-t py-3 first:border-t-0">
                    <p dir="auto" className="whitespace-pre-wrap">
                      {entry.note}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      <bdi>{entry.actorName}</bdi> · {leadDate(entry.createdAt, locale, true)}
                    </p>
                  </li>
                ))}
              </ul>
            )
          }
        </Loaded>
        <Steps steps={[access.edit && { label: t("ProspectWriteNote"), dialog: { kind: "note", lead } }]} open={open} />
      </ClosedRow>
      <ClosedRow title={t("ProspectContact")} summary={lead.phone ? <bdi dir="ltr">{lead.phone}</bdi> : t("ProspectNoPhone")}>
        <LeadContactPanel customer={detail.customer} lead={lead} said={said} />
        <Steps
          steps={[
            lead.phone && { label: t("ProspectCall"), href: `tel:${lead.phone}` },
            lead.email && { label: t("ProspectWriteEmail"), href: `mailto:${lead.email}` },
            access.edit && { label: t("ProspectEdit"), dialog: { kind: "edit", lead } },
            !over && access.edit && access.people && { label: t(lead.seller ? "ProspectGiveOther" : "ProspectGiveOne"), dialog: { kind: "give", leads: [lead] } },
            access.customers && { label: t("ProspectOpenCustomer"), href: `/${orgId}/customers?highlightId=${lead.customerId}` },
          ]}
          open={open}
        />
      </ClosedRow>
      <ClosedRow title={t("ProspectHistory")} summary={t("ProspectHistoryNote")}>
        <Loaded read={history} said={said}>
          {(data) => <LeadActivityTrail entries={data} said={said} />}
        </Loaded>
        <Steps steps={[access.remove && { label: t("ProspectRemove"), dialog: { kind: "remove", lead } }]} open={open} />
      </ClosedRow>
    </ClosedRows>
  );
}
