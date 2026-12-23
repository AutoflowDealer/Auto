import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";

export type Task = FunctionReturnType<typeof api.tasks.list>["page"][number];
export type DueSummary = FunctionReturnType<typeof api.tasks.dueSummary>;

/** A date and a time as a clock on the dealership's wall shows them: "2026-12-22", "16:00". */
export type WallTime = { date: string; time: string };

const wallClocks = new Map<string, Intl.DateTimeFormat>();

export function wallTimeOf(at: number, timeZone: string): WallTime {
  let clock = wallClocks.get(timeZone);
  if (!clock) {
    clock = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
    wallClocks.set(timeZone, clock);
  }
  const part = Object.fromEntries(clock.formatToParts(at).map(({ type, value }) => [type, value]));
  return { date: `${part.year}-${part.month}-${part.day}`, time: `${part.hour}:${part.minute}` };
}

/** The moment the dealership's clock shows this. A time that a clock change skips becomes as much later as the clock moved. */
export function firstInstantOf({ date, time }: WallTime, timeZone: string): number {
  const wall = Date.parse(`${date}T${time}:00Z`);
  const offsetAt = (at: number) => {
    const shown = wallTimeOf(at, timeZone);
    return Date.parse(`${shown.date}T${shown.time}:00Z`) - Math.floor(at / 60_000) * 60_000;
  };
  // Offsets a day before and after are the two that can apply around a clock change.
  const day = 24 * 60 * 60_000;
  const [before, after] = [wall - offsetAt(wall - day), wall - offsetAt(wall + day)];
  const shows = (at: number) => wallTimeOf(at, timeZone).date === date && wallTimeOf(at, timeZone).time === time;
  return shows(before) || !shows(after) ? before : after;
}

/** The moment typed into a form, or null when it is not a date and a time that the dealership's clock ever shows. */
export function instantOf(typed: WallTime, timeZone: string): number | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(typed.date) || !/^\d\d:\d\d$/.test(typed.time)) return null;
  if (Number.isNaN(Date.parse(`${typed.date}T${typed.time}:00Z`))) return null;
  const at = firstInstantOf(typed, timeZone);
  const shown = wallTimeOf(at, timeZone);
  return shown.date === typed.date && shown.time === typed.time ? at : null;
}

/** The same time some calendar days later. */
export function daysLater({ date, time }: WallTime, days: number): WallTime {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return { date: next.toISOString().slice(0, 10), time };
}

/** What a new task's form starts with: the next whole hour. */
export function nextHour(now: number, timeZone: string): WallTime {
  const { date, time } = wallTimeOf(now + 60 * 60_000, timeZone);
  return { date, time: `${time.slice(0, 2)}:00` };
}

type Bucket = { count: number; capped: boolean };
export type TaskGroup = {
  key: "late" | "today" | "tomorrow" | "week" | "later";
  /** How many the server counted, which may be more than the rows loaded so far. */
  total: Bucket;
  rows: Task[];
};

/** Open tasks under the dealership's days, as `dueSummary` cut them. Never by this browser's midnight. */
export function groupTasks(rows: readonly Task[], { late, days, later, laterStart }: DueSummary): TaskGroup[] {
  const [today, tomorrow, ...week] = days;
  const total = (buckets: Bucket[]): Bucket => ({
    count: buckets.reduce((sum, bucket) => sum + bucket.count, 0),
    capped: buckets.some((bucket) => bucket.capped),
  });
  const groups: (TaskGroup & { before: number })[] = [
    { key: "late", total: late, rows: [], before: today.start },
    { key: "today", total: today, rows: [], before: tomorrow.start },
    { key: "tomorrow", total: tomorrow, rows: [], before: week[0].start },
    { key: "week", total: total(week), rows: [], before: laterStart },
    { key: "later", total: later, rows: [], before: Infinity },
  ];
  for (const row of rows) groups.find((group) => row.dueDate < group.before)?.rows.push(row);
  return groups.filter((group) => group.rows.length > 0);
}
