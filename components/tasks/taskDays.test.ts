import { expect, test } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { daysLater, firstInstantOf, groupTasks, instantOf, nextHour, wallTimeOf, type DueSummary, type Task } from "./taskDays";
import { dayText, headline, logText, type Said, type Scope } from "./taskWords";

const AMMAN = "Asia/Amman";
const at = (date: string, time = "00:00", zone = AMMAN) => instantOf({ date, time }, zone)!;
const task = (dueDate: number, facts: object = {}) =>
  ({ _id: `t${dueDate}`, dueDate, assigneeName: "لينا", ...facts }) as unknown as Task;
const DATES = ["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"];
function summary({ late = 0, days = [], later = 0, capped = false }: { late?: number; days?: number[]; later?: number; capped?: boolean }): DueSummary {
  return {
    timeZone: AMMAN,
    late: { count: late, capped },
    days: DATES.map((date, index) => ({ start: at(date), count: days[index] ?? 0, capped: false })),
    later: { count: later, capped: false },
    laterStart: at("2026-12-29"),
  };
}
const said = (locale: "ar" | "en"): Said => ({
  locale,
  t: (key) => dictionaries[locale][key as keyof typeof dictionaries.en] ?? key,
  timeZone: AMMAN,
  today: at("2026-12-22"),
});
const say = (locale: "ar" | "en", scope: Scope, due: DueSummary, first?: Task, allRead = true) => {
  const { turn, calm, sentence, values } = headline(said(locale), scope, due, first, allRead);
  return { turn: turn.replace(/[\u2068\u2069]/g, ""), calm, text: sentence.replace(/\{(\w+)\}/g, (_, key: string) => values[key]) };
};

test("a task falls on the day the server's day starts give it, to the minute", () => {
  const groups = groupTasks(
    [
      task(at("2026-12-22") - 1),
      task(at("2026-12-22")),
      task(at("2026-12-22", "23:59")),
      task(at("2026-12-23")),
      task(at("2026-12-24")),
      task(at("2026-12-28", "23:59")),
      task(at("2026-12-29")),
    ],
    summary({ late: 1, days: [2, 1, 1, 0, 0, 0, 1], later: 1 }),
  );
  expect(groups.map(({ key, rows }) => [key, rows.length])).toEqual([
    ["late", 1],
    ["today", 2],
    ["tomorrow", 1],
    ["week", 2],
    ["later", 1],
  ]);
  expect(groups.find(({ key }) => key === "week")!.total).toEqual({ count: 2, capped: false });
});

test("a typed day and time is the dealership's, whatever this computer's zone is", () => {
  expect(new Date(at("2026-12-22", "16:00")).toISOString()).toBe("2026-12-22T13:00:00.000Z");
  expect(wallTimeOf(Date.UTC(2026, 11, 22, 22, 30), AMMAN)).toEqual({ date: "2026-12-23", time: "01:30" });
  // New York moves its clocks on 8 March 2026: the same wall time is an hour earlier the day after.
  expect(new Date(at("2026-03-07", "10:00", "America/New_York")).toISOString()).toBe("2026-03-07T15:00:00.000Z");
  expect(new Date(at("2026-03-08", "10:00", "America/New_York")).toISOString()).toBe("2026-03-08T14:00:00.000Z");
  expect(instantOf({ date: "", time: "10:00" }, AMMAN)).toBeNull();
  expect(instantOf({ date: "2026-12-22", time: "" }, AMMAN)).toBeNull();
  expect(daysLater({ date: "2026-12-28", time: "09:00" }, 7)).toEqual({ date: "2027-01-04", time: "09:00" });
  expect(nextHour(at("2026-12-22", "23:20"), AMMAN)).toEqual({ date: "2026-12-23", time: "00:00" });
});

test("a time the clock change skips is no moment, and the first one after it is", () => {
  const skipped = { date: "2026-03-08", time: "02:30" };
  expect(instantOf(skipped, "America/New_York")).toBeNull();
  expect(wallTimeOf(firstInstantOf(skipped, "America/New_York"), "America/New_York")).toEqual({ date: "2026-03-08", time: "03:30" });
  // Cairo has no midnight on the day its clocks move, and a task board still has to know when that day starts.
  const cairo = { date: "2026-04-24", time: "00:00" };
  expect(instantOf(cairo, "Africa/Cairo")).toBeNull();
  expect(wallTimeOf(firstInstantOf(cairo, "Africa/Cairo"), "Africa/Cairo")).toEqual({ date: "2026-04-24", time: "01:00" });
});

const lina = task(at("2026-12-22", "12:00"));
test.each([
  ["mine", summary({ late: 1, days: [3] }), "مطلوب منك: المتأخرة أول", "عندك 3 مهام اليوم، [وفي مهمة وحدة متأخرة].", "You have 3 tasks today, [and 1 late task]."],
  ["mine", summary({ days: [2] }), "مطلوب منك: الأولى الساعة 12:00", "عندك [مهمتين اليوم].", "You have [2 tasks today]."],
  ["team", summary({ late: 12 }), "مطلوب من لينا: المتأخرة أول", "على الفريق [12 مهمة متأخرة]، وما في غيرها لليوم.", "The team has [12 late tasks], and nothing else today."],
  ["mine", summary({ late: 500, days: [1], capped: true }), "مطلوب منك: المتأخرة أول", "عندك مهمة وحدة اليوم، [وفي 500 مهمة متأخرة على الأقل].", "You have 1 task today, [and at least 500 late tasks]."],
] as const)("%s: what is needed now, case %#", (scope, due, turn, ar, en) => {
  expect(say("ar", scope, due, lina)).toEqual({ turn, calm: false, text: ar });
  expect(say("en", scope, due, lina).text).toBe(en);
});

test("nothing today says when the next one is, and nothing at all says so", () => {
  const next = (days: number[], first: Task) => say("ar", "mine", summary({ days }), first);
  expect(next([0, 1], task(at("2026-12-23")))).toEqual({
    turn: "ما في شي مطلوب منك اليوم",
    calm: true,
    text: "ما عندك شي اليوم. أول مهمة بعدها [بكرا].",
  });
  expect(next([0, 0, 1], task(at("2026-12-24"))).text).toBe("ما عندك شي اليوم. أول مهمة بعدها [يوم الخميس].");
  expect(say("en", "team", summary({ later: 1 }), task(at("2027-01-05"))).text).toBe(
    "The team has nothing today. The next task is [on 5 January 2027].",
  );
  expect(say("en", "mine", summary({})).text).toBe("You have no open tasks.");
  expect(say("ar", "team", summary({}), undefined, false).text).toBe("ما على الفريق شي اليوم.");
  expect(say("ar", "mine", summary({ later: 2 })).text).toBe("ما عندك شي اليوم. عندك [مهمتين] بعد السبع أيام الجاية.");
});

test("a date in another year says its year", () => {
  expect(dayText(said("en"), at("2026-12-28"))).toBe("28 December");
  expect(dayText(said("ar"), at("2027-01-04"))).toBe("4 يناير 2027");
});

test("the history says in the page's language what the server logged", () => {
  const { t } = said("ar");
  expect(logText(t, { action: "CREATE", details: "Created the task." })).toEqual({ done: "انضافت", changes: [] });
  expect(logText(t, { action: "STATUS_CHANGE", details: "Marked task as completed." }).done).toBe("خلصت");
  expect(logText(t, { action: "STATUS_CHANGE", details: "Marked task as pending." }).done).toBe("رجعت للقائمة");
  expect(logText(t, { action: "UPDATE", details: "Reassigned the task. Linked vehicle." })).toEqual({
    done: "تعدّلت",
    changes: ["انعطت لشخص ثاني", "انربطت بسيارة"],
  });
  expect(logText(t, { action: "UPDATE", details: "Changed priority." }).changes).toEqual(["تغيّر استعجالها"]);
});
