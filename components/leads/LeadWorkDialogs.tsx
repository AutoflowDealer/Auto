"use client";
import { useState, type ReactNode } from "react";
import { ChoiceField, NoteField, SelectField, WhenFields } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { daysLater, firstInstantOf, instantOf, nextHour, wallTimeOf } from "@/components/tasks/taskDays";
import { whenProblem } from "@/components/tasks/taskWords";
import { interpolate } from "@/lib/i18n/interpolate";
import { Who } from "./LeadDialogAbout";
import { sellersKnown, Team, type Person } from "./LeadFields";
import type { Lead } from "./leadView";
import { STAGE_LEFT, TASK_LEFT, type CurrentLead, type FollowUp, type LeadEditor, type Left } from "./useLeadEditor";
import { useDealerClock, type LeadPage } from "./useLeadReads";

export type Shared = Readonly<{ page: LeadPage; editor: LeadEditor; current: CurrentLead; onClose: () => void }>;
export type OneLead = Shared & Readonly<{ lead: Lead }>;

/** The server's limit (MAX_NOTE_LENGTH in convex/utils/leadActivity.ts). */
const NOTE_LENGTH = 2000;
function noteProblem(note: string, t: (key: string) => string): string | undefined {
  if (!note.trim()) return t("ProspectNeedNote");
  return note.trim().length > NOTE_LENGTH ? interpolate(t("ProspectNoteTooLong"), { n: NOTE_LENGTH }) : undefined;
}

export function NoteDialog({ lead, page, editor, onClose }: OneLead) {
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
export function LogDialog({ lead, page, editor, current, onClose }: OneLead) {
  const { access, said } = page;
  const { t } = said;
  const timeZone = useDealerClock(page);
  const [spoke, setSpoke] = useState<"yes" | "no" | null>(null);
  const [note, setNote] = useState("");
  const [next, setNext] = useState<keyof typeof NEXT_DAYS>("no");
  const [tried, setTried] = useState(false);
  const [left, setLeft] = useState<Left | null>(null);
  const taskLeft = Boolean(left?.missing.includes(TASK_LEFT));
  // A refused task is asked for again for the lead as it is now, so that is who the form names.
  const about = taskLeft ? (current(lead.id) ?? lead) : lead;
  const noClock = next !== "no" && !timeZone;
  function followUp({ name, seller }: Lead): FollowUp | null {
    const days = NEXT_DAYS[next];
    if (days === null || !timeZone) return null;
    return {
      title: interpolate(t("ProspectCallTask"), { name: name || t("UnknownCustomer") }),
      dueDate: firstInstantOf(daysLater({ date: wallTimeOf(Date.now(), timeZone).date, time: MORNING }, days), timeZone),
      assignedTo: seller?.id ?? access.me,
    };
  }
  async function submit() {
    if (left && !taskLeft) return left.retry();
    setTried(true);
    // Without the clock a chosen task has no day. It is dropped only by the person who chose it.
    if (noClock) return false;
    // The note is saved. A refused task is asked for again as it is chosen now.
    if (left) return editor.finishLog(about, left.missing.includes(STAGE_LEFT), followUp(about), setLeft);
    if (!spoke || note.trim().length > NOTE_LENGTH) return false;
    const what = t(spoke === "yes" ? "ProspectLogSpoke" : "ProspectLogNoAnswer");
    return editor.log(lead, note.trim() ? `${what}: ${note.trim()}` : what, spoke === "yes", followUp(lead), setLeft);
  }
  return (
    <WorkDialog title={t("ProspectLogTitle")} about={<Who leads={[about]} page={page} />} ok={t(left ? "ProspectTryRest" : "ProspectRecord")} onSubmit={submit} onClose={onClose}>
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
      </Entered>
      {access.addTasks && (timeZone || noClock) && (
        // A task that was refused can still be changed or dropped.
        <fieldset disabled={left !== null && !taskLeft} className="contents">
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
            error={noClock ? t("ProspectNoClockTask") : undefined}
          />
        </fieldset>
      )}
    </WorkDialog>
  );
}

export function DriveDialog({ lead, page, editor, onClose, timeZone }: OneLead & { timeZone: string }) {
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
export function TimedDialog({ page, onClose, children }: Pick<Shared, "page" | "onClose"> & { children: (timeZone: string) => ReactNode }) {
  const { t } = page.said;
  const timeZone = useDealerClock(page);
  return timeZone ? children(timeZone) : <WorkDialog title={t("ProspectClockTitle")} note={t("ProspectClockNote")} onClose={onClose} />;
}
