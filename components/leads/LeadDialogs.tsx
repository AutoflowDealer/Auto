"use client";
import { useState, type ReactNode } from "react";
import type { Id } from "@/convex/_generated/dataModel";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { ChoiceField, NoteField, SelectField, WhenFields } from "@/components/tasks/TaskFields";
import { TaskDialog } from "@/components/tasks/TaskDialog";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { daysLater, firstInstantOf, instantOf, nextHour, wallTimeOf } from "@/components/tasks/taskDays";
import { whenProblem } from "@/components/tasks/taskWords";
import { interpolate } from "@/lib/i18n/interpolate";
import { AddLeadDialog, EditLeadDialog } from "./LeadDialog";
import { namesOf, Who } from "./LeadDialogAbout";
import { LeadCarField,sellersKnown, Team, type Person } from "./LeadFields";
import type { LeadStage } from "./LeadStage";
import { SocialConversationDialog } from "./SocialConversationDialog";
import { isClosed, isolated, LOST_REASONS, type Lead, type LostReason } from "./leadView";
import type { CurrentLead, FollowUp, LeadEditor, Left } from "./useLeadEditor";
import { useDealerClock, type LeadPage } from "./useLeadReads";

export type OpenLeadDialog =
  | { kind: "add"; customerId?: Id<"customers"> }
  | { kind: "edit" | "car" | "log" | "drive" | "task" | "note" | "reopen" | "remove" | "chat"; lead: Lead }
  | { kind: "give" | "stage" | "lost"; leads: readonly Lead[] };

type Shared = Readonly<{ page: LeadPage; editor: LeadEditor; current: CurrentLead; onClose: () => void }>;
type OneLead = Shared & Readonly<{ lead: Lead }>;
type SomeLeads = Shared & Readonly<{ leads: readonly Lead[] }>;

function StageDialog({ leads, page, editor, current, onClose }: SomeLeads) {
  const { t, stageName } = page.said;
  const [stage, setStage] = useState<LeadStage | null>(leads.length === 1 && page.openStages.includes(leads[0].stage) ? leads[0].stage : null);
  const [tried, setTried] = useState(false);
  /** The stage each lead stood at when the choice was made. */
  const [seen, setSeen] = useState(() => leads.map((lead) => lead.stage));
  /** A lead whose save was refused did not move from here, so whoever moves it later is a colleague. */
  const [sent, setSent] = useState<{ stage: LeadStage; refused: ReadonlySet<string> } | null>(null);
  const [moved, setMoved] = useState<ReadonlySet<string>>(new Set());
  const live = leads.map((lead) => current(lead.id) ?? lead);
  const mine = (lead: Lead) => lead.stage === sent?.stage && !sent.refused.has(lead.id);
  const justMoved = live.filter((lead, index) => lead.stage !== seen[index] && !mine(lead));
  // The choice was made for another stage than the one they are at now, so it is asked for again.
  if (justMoved.length > 0) {
    setSeen(live.map((lead) => lead.stage));
    setMoved(new Set([...moved, ...justMoved.map(({ id }) => id)]));
    setStage(null);
    setTried(false);
  }
  async function submit() {
    setTried(true);
    if (stage === null) return false;
    // What an earlier try did move stays known when another stage is sent now.
    setSeen(live.map((lead) => lead.stage));
    setSent({ stage, refused: new Set() });
    return editor.setStage(leads, stage, (ids) => setSent({ stage, refused: new Set(ids) }));
  }
  const about = <Who leads={leads} page={page} />;
  const [first] = live;
  if (live.length === 1 && isClosed(first))
    return <WorkDialog title={t("ProspectStageTitle")} about={about} note={interpolate(t("ProspectStageClosed"), { stage: stageName(first.stage) })} onClose={onClose} />;
  return (
    <WorkDialog title={t("ProspectStageTitle")} about={about} note={t("ProspectStageNote")} ok={t("WorkSave")} onSubmit={submit} onClose={onClose}>
      {moved.size > 0 && (
        <p role="status" className="rounded-xl bg-(--show-panel) px-4 py-3 font-bold sm:col-span-full">
          {live.length === 1
            ? interpolate(t("ProspectStageMoved"), { stage: stageName(first.stage) })
            : interpolate(t("ProspectStageMovedMany"), { names: namesOf(live.filter(({ id }) => moved.has(id)), page) })}
        </p>
      )}
      <ChoiceField
        wide
        label={t("ProspectStage")}
        value={stage}
        onChange={setStage}
        options={page.openStages.map((one) => [one, stageName(one)] as const)}
        error={tried && !stage ? t("ProspectNeedStage") : undefined}
      />
    </WorkDialog>
  );
}

function LostDialog({ leads, page, editor, onClose }: SomeLeads) {
  const { t } = page.said;
  const [reason, setReason] = useState<LostReason | null>(null);
  const [tried, setTried] = useState(false);
  async function submit() {
    setTried(true);
    return reason !== null && editor.lose(leads, reason);
  }
  return (
    <WorkDialog
      title={t(leads.length > 1 ? "ProspectLostTitleMany" : "ProspectLostTitle")}
      about={<Who leads={leads} page={page} />}
      note={t("ProspectLostNote")}
      ok={t("ProspectRecord")}
      onSubmit={submit}
      onClose={onClose}
    >
      <ChoiceField
        wide
        label={t("ProspectWhy")}
        value={reason}
        onChange={setReason}
        options={LOST_REASONS.map((one) => [one, t(`ProspectLost_${one}`)] as const)}
        error={tried && !reason ? t("ProspectNeedWhy") : undefined}
      />
    </WorkDialog>
  );
}

/** To one of the team, or, for someone who did not buy, back to be followed up by the same person or another. */
function GiveDialog({ leads, page, editor, onClose, reopen }: SomeLeads & { reopen?: boolean }) {
  const { orgId, access, said } = page;
  const { t } = said;
  const [first] = leads;
  const alone = leads.length === 1 ? first : undefined;
  const [seller, setSeller] = useState<string>((reopen && first.seller?.id) || "");
  const [tried, setTried] = useState(false);
  async function submit(people: readonly Person[]) {
    setTried(true);
    const chosen = people.find(({ id }) => id === seller)?.id;
    if (reopen) return editor.reopen(first, chosen === first.seller?.id ? undefined : chosen);
    return chosen !== undefined && editor.give(leads, chosen);
  }
  return (
    <Team orgId={orgId} access={access} known={sellersKnown(alone)}>
      {(people, failed) => (
        <WorkDialog
          title={t(reopen ? "ProspectReopenTitle" : "ProspectGiveTitle")}
          about={<Who leads={leads} page={page} />}
          note={t(reopen ? "ProspectReopenNote" : "ProspectGiveNote")}
          ok={t(reopen ? "ProspectReopen" : "ProspectGiveIt")}
          onSubmit={() => submit(people)}
          onClose={onClose}
        >
          {access.people && (
            <SelectField
              label={t("ProspectSeller")}
              value={seller}
              onChange={setSeller}
              options={[
                // The server keeps the salesperson when none is sent, so taking them off is not offered.
                ...(reopen && first.seller ? [] : [["", t(reopen ? "ProspectNobody" : "ProspectChoose")] as const]),
                ...people.map(({ id, name }) => [id, name] as const),
              ]}
              error={!reopen && tried && !seller ? t("ProspectNeedSeller") : undefined}
            />
          )}
          {failed && <p className="text-[0.9375rem] text-(--show-amber-text) sm:col-span-full">{t("ProspectPeopleFailed")}</p>}
        </WorkDialog>
      )}
    </Team>
  );
}

function CarDialog({ lead, page, editor, onClose }: OneLead) {
  const { t } = page.said;
  const [car, setCar] = useState<Lead["car"]>(null);
  const [tried, setTried] = useState(false);
  async function submit() {
    setTried(true);
    return car !== null && editor.setCar(lead, car.id);
  }
  return (
    <WorkDialog title={t("ProspectCarTitle")} about={<Who leads={[lead]} page={page} />} ok={t("WorkSave")} onSubmit={submit} onClose={onClose}>
      <LeadCarField required orgId={page.orgId} chosen={car} onChoose={setCar} error={tried && !car ? t("ProspectNeedCar") : undefined} />
    </WorkDialog>
  );
}

function NoteDialog({ lead, page, editor, onClose }: OneLead) {
  const { t } = page.said;
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const wrong = noteProblem(note, t);
  async function submit() {
    setTried(true);
    return wrong === undefined && editor.note(lead, note.trim());
  }
  return (
    <WorkDialog title={t("ProspectNoteTitle")} about={<Who leads={[lead]} page={page} />} note={t("ProspectNoteNote")} ok={t("WorkSave")} onSubmit={submit} onClose={onClose}>
      <NoteField label={t("ProspectNoteWhat")} value={note} onChange={setNote} error={tried ? wrong : undefined} />
    </WorkDialog>
  );
}

/** The server's limit (MAX_NOTE_LENGTH in convex/utils/leadActivity.ts). */
const NOTE_LENGTH = 2000;
function noteProblem(note: string, t: (key: string) => string): string | undefined {
  if (!note.trim()) return t("ProspectNeedNote");
  return note.trim().length > NOTE_LENGTH ? interpolate(t("ProspectNoteTooLong"), { n: NOTE_LENGTH }) : undefined;
}

const NEXT_DAYS = { no: null, tomorrow: 1, week: 7 } as const;
const MORNING = "10:00";

/** The fields of a record. Once a part of it is saved they stay as entered, under what is still missing. */
function Entered({ left, children }: Readonly<{ left: Left | null; children: ReactNode }>) {
  return (
    <>
      {left && (
        <p role="status" className="rounded-xl bg-(--show-panel) px-4 py-3 font-bold sm:col-span-full">
          {left.said}
        </p>
      )}
      <fieldset disabled={Boolean(left)} className="contents">
        {children}
      </fieldset>
    </>
  );
}

/** What came of a call or a visit, and when to speak again. */
function LogDialog({ lead, page, editor, onClose }: OneLead) {
  const { access, said } = page;
  const { t } = said;
  const timeZone = useDealerClock(page);
  const [spoke, setSpoke] = useState<"yes" | "no" | null>(null);
  const [note, setNote] = useState("");
  const [next, setNext] = useState<keyof typeof NEXT_DAYS>("no");
  const [tried, setTried] = useState(false);
  const [left, setLeft] = useState<Left | null>(null);
  async function submit() {
    if (left) return left.retry();
    setTried(true);
    if (!spoke || note.trim().length > NOTE_LENGTH) return false;
    const what = t(spoke === "yes" ? "ProspectLogSpoke" : "ProspectLogNoAnswer");
    const days = NEXT_DAYS[next];
    const again: FollowUp | null =
      days === null || !timeZone
        ? null
        : {
            title: interpolate(t("ProspectCallTask"), { name: lead.name || t("UnknownCustomer") }),
            dueDate: firstInstantOf(daysLater({ date: wallTimeOf(Date.now(), timeZone).date, time: MORNING }, days), timeZone),
            assignedTo: lead.seller?.id ?? access.me,
          };
    return editor.log(lead, note.trim() ? `${what}: ${note.trim()}` : what, spoke === "yes", again, setLeft);
  }
  return (
    <WorkDialog title={t("ProspectLogTitle")} about={<Who leads={[lead]} page={page} />} ok={t(left ? "ProspectTryRest" : "ProspectRecord")} onSubmit={submit} onClose={onClose}>
      <Entered left={left}>
      <ChoiceField
        wide
        label={t("ProspectLogResult")}
        value={spoke}
        onChange={setSpoke}
        options={[
          ["yes", t("ProspectLogSpoke")],
          ["no", t("ProspectLogNoAnswer")],
        ]}
        error={tried && !spoke ? t("ProspectNeedResult") : undefined}
      />
      <NoteField optional label={t("ProspectLogWhat")} value={note} onChange={setNote} error={tried && note.trim() ? noteProblem(note, t) : undefined} />
      {access.addTasks && timeZone && (
        <ChoiceField
          wide
          label={t("ProspectLogAgain")}
          value={next}
          onChange={setNext}
          options={[
            ["no", t("WorkNo")],
            ["tomorrow", t("WorkTomorrow")],
            ["week", t("WorkFollowWeek")],
          ]}
        />
      )}
      </Entered>
    </WorkDialog>
  );
}

function DriveDialog({ lead, page, editor, onClose, timeZone }: OneLead & { timeZone: string }) {
  const { orgId, access, said } = page;
  const { t } = said;
  const [when, setWhen] = useState(() => nextHour(Date.now(), timeZone));
  const [seller, setSeller] = useState<string>(lead.seller?.id ?? access.me);
  const [tried, setTried] = useState(false);
  const [left, setLeft] = useState<Left | null>(null);
  const dueDate = instantOf(when, timeZone);
  const me: Person = { id: access.me, name: t("WorkMe") };
  const known = [me, ...sellersKnown(lead).filter(({ id }) => id !== access.me)];
  async function submit(people: readonly Person[]) {
    if (left) return left.retry();
    setTried(true);
    const assignedTo = people.find(({ id }) => id === seller)?.id;
    if (dueDate === null || !assignedTo) return false;
    const title = interpolate(t("ProspectDriveTask"), { name: lead.name || t("UnknownCustomer") });
    return editor.drive(lead, { title, dueDate, assignedTo }, access.edit, setLeft);
  }
  return (
    <Team orgId={orgId} access={access} known={known}>
      {(people, failed) => (
        <WorkDialog title={t("ProspectDriveTitle")} about={<Who leads={[lead]} page={page} />} note={t("ProspectDriveNote")} ok={t(left ? "ProspectTryRest" : "ProspectDriveOk")} onSubmit={() => submit(people)} onClose={onClose}>
          <Entered left={left}>
            <WhenFields value={when} onChange={setWhen} error={tried && dueDate === null ? whenProblem(said, when) : undefined} />
            <SelectField wide label={t("ProspectDriveWho")} value={seller} onChange={setSeller} options={people.map(({ id, name }) => [id, name] as const)} />
            {failed && <p className="text-[0.9375rem] text-(--show-amber-text) sm:col-span-full">{t("WorkPeopleFailed")}</p>}
          </Entered>
        </WorkDialog>
      )}
    </Team>
  );
}

/** A day and a time need the dealership's clock. */
function TimedDialog({ page, onClose, children }: Pick<Shared, "page" | "onClose"> & { children: (timeZone: string) => ReactNode }) {
  const { t } = page.said;
  const timeZone = useDealerClock(page);
  return timeZone ? children(timeZone) : <WorkDialog title={t("ProspectClockTitle")} note={t("ProspectClockNote")} onClose={onClose} />;
}

/**
 * Why nothing more may be sent from a chat that is open. It stays with the person it was opened for, and
 * so does what was typed: a reply written to one customer never goes to the next one.
 */
function chatStopped(opened: Lead, live: Lead | null | undefined, t: (key: string) => string): string | undefined {
  if (live === null) return t("ProspectChatGone");
  if (!live || live.customerId === opened.customerId) return undefined;
  return interpolate(t("ProspectChatCustomerChanged"), { name: isolated(live.name || t("UnknownCustomer")) });
}

/** The one open dialog. Each kind is only for someone who may do it, whatever opened it. */
export function LeadDialogs({ dialog, unchecked, ...shared }: Shared & Readonly<{
  dialog: OpenLeadDialog;
  /** The read of the open lead failed: whose chat it is now is not known. */
  unchecked?: boolean;
}>) {
  const { page, editor, onClose } = shared;
  const { orgId, access, said } = page;
  const { t } = said;
  if (dialog.kind === "add") return <AddLeadDialog {...shared} customerId={dialog.customerId} />;
  if (dialog.kind === "chat") {
    const { lead } = dialog;
    return (
      <OptionalWidgetBoundary widget="lead-chat" fallback={<WorkDialog title={t("ProspectChat")} note={t("ProspectChatFailed")} onClose={onClose} />}>
        <SocialConversationDialog
          open
          customerId={lead.customerId}
          recipient={lead.name}
          stopped={unchecked ? t("ProspectChatUnchecked") : chatStopped(lead, shared.current(lead.id), t)}
          onOpenChange={(open) => !open && onClose()}
        />
      </OptionalWidgetBoundary>
    );
  }
  if (dialog.kind === "remove")
    return access.remove ? (
      <WorkDialog
        title={t("ProspectRemoveTitle")}
        about={<Who leads={[dialog.lead]} page={page} />}
        note={t(access.edit ? "ProspectRemoveNote" : "ProspectRemoveNoteOnly")}
        ok={t("ProspectRemoveIt")}
        onSubmit={() => editor.remove(dialog.lead)}
        onClose={onClose}
      />
    ) : null;
  if (dialog.kind === "drive" || dialog.kind === "task") {
    if (!access.addTasks) return null;
    const { kind, lead } = dialog;
    return (
      <TimedDialog page={page} onClose={onClose}>
        {(timeZone) =>
          kind === "drive" ? (
            <DriveDialog {...shared} lead={lead} timeZone={timeZone} />
          ) : (
            // The customer and the car are this lead's, so the form does not ask for them.
            <TaskDialog
              orgId={orgId}
              me={access.me}
              timeZone={timeZone}
              access={{ create: true, edit: false, remove: false, customers: false, vehicles: false, people: access.people }}
              onAdd={(task) => editor.addTask(lead, task)}
              onEdit={async () => false}
              onClose={onClose}
            />
          )
        }
      </TimedDialog>
    );
  }
  if (!access.edit) return null;
  switch (dialog.kind) {
    case "edit":
      return <EditLeadDialog {...shared} lead={dialog.lead} />;
    case "car":
      return access.cars ? <CarDialog {...shared} lead={dialog.lead} /> : null;
    case "log":
      return <LogDialog {...shared} lead={dialog.lead} />;
    case "note":
      return <NoteDialog {...shared} lead={dialog.lead} />;
    case "reopen":
      return <GiveDialog {...shared} reopen leads={[dialog.lead]} />;
    case "give":
      return access.people ? <GiveDialog {...shared} leads={dialog.leads} /> : null;
    case "stage":
      return <StageDialog {...shared} leads={dialog.leads} />;
    case "lost":
      return <LostDialog {...shared} leads={dialog.leads} />;
  }
}
