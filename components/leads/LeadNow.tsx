import Link from "next/link";
import type { ReactNode } from "react";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { dayText, timeText, type Said } from "@/components/tasks/taskWords";
import { counted } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { leadDate } from "./leadDates";
import { leadSource } from "./leadDisplay";
import type { OpenLeadDialog } from "./LeadDialogs";
import { howLong, isolated, quietDays, situationOf, waitText, type Lead, type Wait } from "./leadView";
import type { LeadMessages, LeadPage, LeadRelations, Read } from "./useLeadReads";

export type LeadTask = LeadRelations["tasks"][number];
type LinkedSale = Readonly<{ _id: string }> | null;

export type LeadContext = Readonly<{
  page: LeadPage;
  lead: Lead;
  open: (dialog: OpenLeadDialog) => void;
  /** The dealership's clock, for days and times. */
  clock: Said;
}>;

/** A link or a button; the first of a panel is its main one. */
type Step = Readonly<{ label: string } & ({ href: string; out?: boolean } | { dialog: OpenLeadDialog } | { press: () => void })>;

export function Steps({ steps, open, lead: hasMain = false }: Readonly<{
  steps: readonly (Step | false | null | undefined | "")[];
  open: LeadContext["open"];
  /** The first one is the page's one main button. */
  lead?: boolean;
}>) {
  const shown = steps.filter((step) => Boolean(step)) as Step[];
  if (shown.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2.5">
      {shown.map((step, index) => {
        const look = hasMain && index === 0 ? mainButton : outlineButton;
        if ("href" in step)
          return step.out || !step.href.startsWith("/") ? (
            <a key={step.label} href={step.href} {...(step.out ? { target: "_blank", rel: "noreferrer" } : {})} className={look}>
              {step.label}
            </a>
          ) : (
            <Link key={step.label} prefetch={false} href={step.href} className={look}>
              {step.label}
            </Link>
          );
        return (
          <button
            key={step.label}
            type="button"
            {...("dialog" in step ? { "aria-haspopup": "dialog" as const } : {})}
            onClick={() => ("dialog" in step ? open(step.dialog) : step.press())}
            className={look}
          >
            {step.label}
          </button>
        );
      })}
    </div>
  );
}

/** Where a sale for this lead starts: the sales form with the person and the car already in it. */
export const saleHref = ({ orgId, access }: LeadPage, lead: Lead) =>
  access.sell && lead.car ? `/${orgId}/sales?leadId=${lead.id}&customerId=${lead.customerId}&vehicleId=${lead.car.id}` : null;

function Next({ title, note, children }: Readonly<{ title: string; note: string; children: ReactNode }>) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5">
      <div className="min-w-0 flex-[1_1_200px]">
        <p className="font-bold">{title}</p>
        <p className="text-sm text-muted-foreground">{note}</p>
      </div>
      {children}
    </li>
  );
}

/** While what decides the panel is still being read. */
const NowBones = ({ label }: Readonly<{ label: string }>) => (
  <div className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")} role="status">
    <span className="sr-only">{label}</span>
    <div aria-hidden className={cn(skeletonBar, "h-9 w-4/5")} />
    <div aria-hidden className={cn(skeletonBar, "h-11 w-40")} />
  </div>
);

/** What is needed now and from whom, one main button for it, and what comes after. */
export function LeadNow({ context, wait, messages, tasks, due, sale }: Readonly<{
  context: LeadContext;
  wait: Wait | null;
  messages: Read<LeadMessages>;
  /** Absent for someone who may not see them. */
  tasks: Read<unknown> | undefined;
  /** The first task of this lead that is late or due today. */
  due: LeadTask | undefined;
  /** The sale of a lead that bought. Absent while it is read, or for someone who may not see sales. */
  sale?: Read<LinkedSale>;
}>) {
  const { page, lead, open, clock } = context;
  const { orgId, access, said } = page;
  const { t, now, locale } = said;
  const messagesRead = messages.state === "ready";
  const situation = situationOf({ lead, wait, messagesRead, tasksRead: !tasks || tasks.state === "ready", taskDue: Boolean(due), now });
  const mine = lead.seller?.id === access.me;
  const from = mine
    ? t("ProspectFromYou")
    : lead.seller
      ? interpolate(t("ProspectFromSeller"), { seller: isolated(lead.seller.name || t("Unknown")) })
      : t("ProspectFromTeam");
  const call = lead.phone && { label: t("ProspectCall"), href: `tel:${lead.phone}` };
  const log = access.edit && { label: t("ProspectLog"), dialog: { kind: "log", lead } as const };
  const give = access.edit && access.people && !lead.seller && { label: t("ProspectGiveOne"), dialog: { kind: "give", leads: [lead] } as const };
  const lose = access.edit && { label: t("ProspectWillNotBuy"), dialog: { kind: "lost", leads: [lead] } as const };
  const chat = messagesRead && messages.data.total > 0 && { label: t("ProspectOpenChat"), dialog: { kind: "chat", lead } as const };
  const newest = messagesRead ? messages.data.messages.find(({ waiting }) => waiting) : undefined;
  const unsure = messages.state === "failed" && situation !== "won" && situation !== "lost" && situation !== "unknown";
  const saleOf = sale?.state === "ready" ? sale.data : null;

  const panels: Record<typeof situation, { turn: string; calm?: boolean; sentence: string; values?: Record<string, string>; body?: ReactNode; steps: Parameters<typeof Steps>[0]["steps"] }> = {
    waiting: {
      turn: from,
      sentence: t("ProspectOneWaiting"),
      values: { time: wait ? waitText(said, wait, now) : "" },
      body: newest && (
        <p className="mb-5">
          {interpolate(t("ProspectWrote"), { where: leadSource(newest.platform === "instagram" ? "Instagram" : "Facebook", locale) })}{" "}
          <q dir="auto" className="line-clamp-4 whitespace-pre-line font-bold [quotes:none] [unicode-bidi:isolate]">
            {newest.text}
          </q>
        </p>
      ),
      steps: [
        { label: t(access.edit ? "ProspectOpenReply" : "ProspectOpenChat"), dialog: { kind: "chat", lead } },
        log,
        give,
      ],
    },
    first: {
      turn: from,
      sentence: t("ProspectOneFirst"),
      body: <p className="mb-5">{interpolate(t("ProspectOneFirstNote"), { time: howLong(said, lead.addedAt, now) })}</p>,
      steps: [call || chat, log, give],
    },
    task: {
      turn: due ? interpolate(t("ProspectTaskFrom"), { seller: isolated(due.assignedUserName || t("Unknown")) }) : from,
      sentence: "{task}",
      values: { task: due?.title ?? "" },
      body: due && (
        <p className="mb-5 font-bold">
          {[dayText(clock, due.dueDate), timeText(clock, due.dueDate)].filter(Boolean).join(" · ")}
          {due.dueDate < now && <span className="text-(--show-accent-text)"> · {t("WorkLate")}</span>}
        </p>
      ),
      steps: [log, access.seeTasks && { label: t("ProspectOpenTasks"), href: `/${orgId}/tasks` }, call],
    },
    quiet: {
      turn: from,
      sentence: t("ProspectOneQuiet"),
      values: { days: counted(said, "ProspectDays", quietDays(lead, now)) },
      steps: [give, call || chat, log, lose],
    },
    nocar: {
      turn: from,
      sentence: t("ProspectOneNoCar"),
      body: <p className="mb-5">{t("ProspectOneNoCarNote")}</p>,
      steps: [access.edit && access.cars && { label: t("ProspectPickCar"), dialog: { kind: "car", lead } }, call || chat],
    },
    ok: {
      // Someone who may not see the tasks is told only what was looked at.
      turn: t(tasks ? "ProspectOneOk" : "ProspectAllAnswered"),
      calm: true,
      sentence: t("ProspectOneOkHead"),
      values: { time: howLong(said, lead.workedAt, now) },
      steps: [],
    },
    unknown: {
      turn: t("ProspectTurnUnknown"),
      sentence: t("ProspectOneUnknown"),
      steps: [messages.state === "failed" && { label: t("WorkRetry"), press: messages.retry }],
    },
    unchecked: {
      turn: t("ProspectTurnUnknown"),
      sentence: t("ProspectOneUnchecked"),
      steps: [tasks?.state === "failed" && { label: t("WorkRetry"), press: tasks.retry }],
    },
    won: {
      turn: t("ProspectStage_WON"),
      calm: true,
      sentence: t(lead.car ? "ProspectOneWon" : "ProspectOneWonNoCar"),
      values: { car: lead.car?.name ?? "" },
      body: (
        <p className="mb-5">
          {t(sale?.state === "failed" ? "ProspectSaleUnknown" : sale?.state === "ready" && !saleOf ? "ProspectNoSale" : "ProspectOneWonNote")}
        </p>
      ),
      steps: [
        access.sales && saleOf && { label: t("ProspectOpenDeal"), href: `/${orgId}/sales/${saleOf._id}/deal` },
        access.customers && { label: t("ProspectOpenCustomer"), href: `/${orgId}/customers?highlightId=${lead.customerId}` },
      ],
    },
    lost: {
      turn: t("ProspectStage_LOST"),
      sentence: lead.lostReason ? t(`ProspectLost_${lead.lostReason}`) : t("ProspectNoReason"),
      body: lead.lostAt && <p className="mb-5">{interpolate(t("ProspectLostOn"), { date: leadDate(lead.lostAt, locale) })}</p>,
      steps: [
        access.edit && { label: t("ProspectReopen"), dialog: { kind: "reopen", lead } },
        access.edit && { label: t(lead.lostReason ? "ProspectOtherReason" : "ProspectSayWhy"), dialog: { kind: "lost", leads: [lead] } },
      ],
    },
  };
  const { turn, calm, sentence, values, body, steps } = panels[situation];
  const over = situation === "won" || situation === "lost";
  if ((messages.state === "loading" && !over) || (situation === "unchecked" && tasks?.state === "loading")) return <NowBones label={t("ProspectLoading")} />;
  const sell = saleHref(page, lead);
  return (
    <StatusPanel id="lead-now" turn={turn} calm={calm} sentence={sentence} values={values}>
      {unsure && (
        <div className="-mt-1 mb-4 flex flex-wrap items-center gap-3">
          <p className="font-bold text-(--show-amber-text)">{t("ProspectOneUnsure")}</p>
          <button type="button" onClick={messages.state === "failed" ? messages.retry : undefined} className={outlineButton}>
            {t("WorkRetry")}
          </button>
        </div>
      )}
      {body}
      <Steps steps={steps} open={open} lead={!over || situation === "won"} />
      {!over && situation !== "unknown" && (access.addTasks || sell) && (
        <div className="mt-6 border-t pt-4">
          <h3 className="font-extrabold">{t("ProspectAfter")}</h3>
          <ul>
            {access.addTasks && (
              <Next title={t("ProspectAfterDrive")} note={t("ProspectAfterDriveNote")}>
                <Steps steps={[{ label: t("ProspectSetTime"), dialog: { kind: "drive", lead } }]} open={open} />
              </Next>
            )}
            {sell && (
              <Next title={t("ProspectAfterSale")} note={t("ProspectAfterSaleNote")}>
                <Steps steps={[{ label: t("ProspectStartSale"), href: sell }]} open={open} />
              </Next>
            )}
          </ul>
        </div>
      )}
    </StatusPanel>
  );
}
