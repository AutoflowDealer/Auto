import { counted, weekday, type Wording } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { wallTimeOf, type DueSummary, type Task, type WallTime } from "./taskDays";

/**
 * Everything a part needs to say something: the words, the dealership's clock, and which day it is there.
 * The server says the time zone. Until it has, days and times are left out rather than guessed.
 */
export type Said = Wording & Readonly<{ timeZone: string | null; today: number }>;

/** "22 December", with the year when it is not this one. Empty while the clock is not known. */
export function dayText({ locale, timeZone, today }: Said, at: number): string {
  if (!timeZone) return "";
  const sameYear = wallTimeOf(at, timeZone).date.slice(0, 4) === wallTimeOf(today, timeZone).date.slice(0, 4);
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-u-nu-latn" : "en-GB", {
    day: "numeric",
    month: "long",
    year: sameYear ? undefined : "numeric",
    timeZone,
  }).format(at);
}

export const timeText = ({ timeZone }: Said, at: number) => (timeZone ? wallTimeOf(at, timeZone).time : "");

/** What is wrong with a day and a time typed into a form that did not give a moment. */
export const whenProblem = ({ t }: Pick<Said, "t">, { date, time }: WallTime) =>
  t(date && time ? "WorkTimeSkipped" : "WorkNeedWhen");

type Bucket = { count: number; capped: boolean };

/** "3 tasks", or "at least 500 tasks" past the server's counting limit. */
export function tasksText(said: Said, family: "WorkTasks" | "WorkLateTasks", { count, capped }: Bucket): string {
  const tasks = counted(said, family, count);
  return capped ? interpolate(said.t("WorkAtLeast"), { tasks }) : tasks;
}

export type Scope = "mine" | "team";
export type Headline = {
  turn: string;
  calm: boolean;
  /** There is no open task at all. */
  none?: boolean;
  /** For StatusPanel: `sentence` with its marks, and what goes into it. */
  sentence: string;
  values: Record<string, string>;
};

/**
 * What is needed now and from whom. `first` is the earliest open task among the pages read so far.
 * That there are none is said only when every page was read and the counts agree.
 */
export function headline(
  said: Said,
  scope: Scope,
  { timeZone, late, days, later }: DueSummary,
  first: Task | undefined,
  allRead: boolean,
): Headline {
  const { t } = said;
  const whose = scope === "mine" ? "Mine" : "Team";
  const [today, ...ahead] = days;
  if (late.count + today.count > 0) {
    const values = { today: tasksText(said, "WorkTasks", today), late: tasksText(said, "WorkLateTasks", late) };
    const kind = late.count === 0 ? "Today" : today.count === 0 ? "Late" : "Both";
    const turn =
      first &&
      interpolate(t(`WorkTurn${whose}${late.count > 0 ? "Late" : "Today"}`), {
        // Marks that keep a name's own direction out of the sentence's.
        name: `\u2068${first.assigneeName}\u2069`,
        time: timeText(said, first.dueDate),
      });
    return { turn: turn ?? "", calm: false, sentence: t(`WorkHead${whose}${kind}`), values };
  }
  const turn = t(`WorkTurn${whose}Calm`);
  const next = ahead.findIndex((day) => day.count > 0);
  const when =
    next === 0
      ? t("WorkTomorrowIn")
      : next > 0
        ? interpolate(t("WorkOnDay"), { day: weekday(said.locale, ahead[next].start, timeZone) })
        : first && interpolate(t("WorkOnDay"), { day: dayText(said, first.dueDate) });
  if (when) return { turn, calm: true, sentence: t(`WorkHead${whose}Next`), values: { when } };
  if (later.count > 0)
    return { turn, calm: true, sentence: t(`WorkHead${whose}Later`), values: { later: tasksText(said, "WorkTasks", later) } };
  return allRead
    ? { turn, calm: true, none: true, sentence: t(`WorkHead${whose}None`), values: {} }
    : { turn, calm: true, sentence: t(`WorkHead${whose}Clear`), values: {} };
}

/** The server's log lines (convex/tasks.ts) that say more than who did it and when. */
const LOG_DETAILS: Record<string, string> = {
  "Reassigned the task": "WorkLogReassigned",
  "Changed title": "WorkLogTitle",
  "Updated description": "WorkLogDescription",
  "Changed priority": "WorkLogPriority",
  "Linked customer": "WorkLogCustomerLinked",
  "Removed customer link": "WorkLogCustomerRemoved",
  "Linked vehicle": "WorkLogVehicleLinked",
  "Removed vehicle link": "WorkLogVehicleRemoved",
};

/** One line of a task's history in the page's language: what was done, and which parts changed. */
export function logText(t: Wording["t"], { action, details }: { action: string; details: string }) {
  const status = details === "Marked task as completed." ? "Completed" : "Pending";
  const known = ["CREATE", "UPDATE", "RESCHEDULE", "CANCEL"].includes(action);
  const changes =
    action === "UPDATE"
      ? details
          .split(".")
          .map((part) => part.trim())
          .map((part) => (part.startsWith("Updated communication method") ? "WorkLogMethod" : LOG_DETAILS[part]))
          .filter((key): key is string => key !== undefined)
          .map(t)
      : [];
  return { done: t(`WorkLog${action === "STATUS_CHANGE" ? status : known ? action : "UPDATE"}`), changes };
}
