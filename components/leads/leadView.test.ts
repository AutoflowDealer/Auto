import { expect, test } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { groupLeads, listHeadline, placeOf, situationOf, waitText, type Lead, type ListFacts, type Wait } from "./leadView";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = Date.UTC(2026, 11, 23, 12);
const wordingOf = (locale: "en" | "ar"): Wording => {
  const texts: Record<string, string> = getDictionary(locale);
  return { locale, t: (key) => texts[key] ?? key };
};
const en = wordingOf("en");
const seller = (id: string) => ({ id: id as Id<"users">, name: id });
const lead = (id: string, more: Partial<Lead> = {}): Lead => ({
  id: id as Id<"leads">, customerId: "c" as Id<"customers">, name: id, car: { id: "v" as Id<"vehicles">, name: "2021 Kia" }, seller: null,
  stage: "CONTACTED", source: "Phone", note: "", addedAt: now - DAY, workedAt: now - DAY, ...more,
});
const wait: Wait = { since: now - 2 * DAY, atLeast: false };
const counts = (quietCount: number, more = {}) => ({ activeCount: 9, quietCount, unassignedQuietCount: 0, longestQuietDays: null, complete: true, ...more });
const facts = (more: Partial<ListFacts> = {}): ListFacts => ({
  waiting: { count: 0, complete: true }, quiet: counts(0), first: 0, allRead: true, open: 9, me: "me", ...more,
});
const plain = (text = "") => text.replace(/[\u2068\u2069]/g, "");

test("who waits for our reply comes before new and quiet leads, and the longest wait names whose turn it is", () => {
  const waiting = { waiting: { count: 3, complete: true }, first: 2, quiet: counts(5) };
  const said = (one: Lead) => listHeadline(en, now, facts({ ...waiting, longest: { wait, lead: one } }));
  expect(said(lead("Omar", { seller: seller("me") }))).toMatchObject({ main: "reply", sentence: "[3 of 9 leads] are waiting for our reply." });
  expect(plain(said(lead("Omar", { seller: seller("me") })).turn)).toBe("Your turn: Omar has waited 2 days");
  expect(plain(said(lead("Omar", { seller: seller("Lina") })).turn)).toBe("Lina's turn: Omar has waited 2 days");
  expect(plain(said(lead("Omar")).turn)).toBe("Omar has waited 2 days, and has no salesperson");
});

test("that nobody waits is said only when every chat and every lead was read", () => {
  const calm = listHeadline(en, now, facts());
  expect(calm).toMatchObject({ calm: true, sentence: "You have [9 leads], and nobody is waiting.", main: null });
  const unsure: Partial<ListFacts>[] = [
    { waiting: { count: 0, complete: false } },
    { waiting: null },
    { quiet: null },
    { quiet: counts(0, { complete: false }) },
    { allRead: false },
  ];
  for (const one of unsure) {
    const said = listHeadline(en, now, facts(one));
    expect(said.calm).toBeFalsy();
    expect(said.sentence).not.toContain("nobody is waiting");
  }
  expect(listHeadline(en, now, facts({ waiting: null })).main).toBe("retry");
  expect(listHeadline(en, now, facts({ waiting: null })).unsure).toBe("We could not check whether someone is waiting for a reply.");
});

test("what was not checked is said also when something else comes first", () => {
  const said = listHeadline(en, now, facts({ waiting: { count: 1, complete: false }, longest: { wait, lead: lead("Omar") } }));
  // Not every chat was read, so one is not "one of nine".
  expect(said.sentence).toBe("[1 lead] is waiting for our reply.");
  expect(said.unsure).toBe("Not every chat was checked. Someone else may be waiting too.");
  expect(listHeadline(en, now, facts({ first: 2, allRead: false })).sentence).toBe("[At least 2 new leads] need a first call.");
  expect(listHeadline(en, now, facts({ quiet: counts(4, { complete: false }) })).sentence).toBe("[At least 4 leads] have had no update for a week or more.");
});

test("a wait behind messages that were not read is a floor", () => {
  expect(waitText(en, wait, now)).toBe("2 days");
  expect(waitText(en, { ...wait, atLeast: true }, now)).toBe("at least 2 days");
  expect(waitText(wordingOf("ar"), { since: now - 3 * HOUR, atLeast: true }, now)).toBe("3 ساعات على الأقل");
});

test("each open lead stands in one group, the longest wait on top", () => {
  const leads = [
    lead("new", { stage: "NEW" }),
    lead("old", { workedAt: now - 9 * DAY }),
    lead("older", { workedAt: now - 30 * DAY }),
    lead("late reply", { workedAt: now - 30 * DAY }),
    lead("early reply", { stage: "NEW" }),
    lead("moving"),
  ];
  const waits = new Map<string, Wait>([["late reply", { since: now - HOUR, atLeast: false }], ["early reply", wait]]);
  const names = Object.fromEntries(Object.entries(groupLeads(leads, waits, now)).map(([place, rows]) => [place, rows.map(({ id }) => id)]));
  expect(names).toEqual({ waiting: ["early reply", "late reply"], first: ["new"], quiet: ["older", "old"], moving: ["moving"] });
  expect(placeOf(lead("new and old", { stage: "NEW", workedAt: now - 8 * DAY }), new Map(), now)).toBe("quiet");
});

test("one lead's page puts first what cannot wait, and is calm only when the messages were read", () => {
  const of = (one: Lead, more = {}) => situationOf({ lead: one, wait: null, messagesRead: true, tasksRead: true, taskDue: false, now, ...more });
  expect(of(lead("a", { stage: "NEW" }), { wait, taskDue: true })).toBe("waiting");
  expect(of(lead("a", { stage: "WON" }), { wait })).toBe("won");
  expect(of(lead("a"), { taskDue: true })).toBe("task");
  expect(of(lead("a", { stage: "NEW" }))).toBe("first");
  expect(of(lead("a", { workedAt: now - 8 * DAY }))).toBe("quiet");
  expect(of(lead("a", { car: null }))).toBe("nocar");
  expect(of(lead("a"))).toBe("ok");
  expect(of(lead("a"), { messagesRead: false })).toBe("unknown");
  expect(of(lead("a"), { tasksRead: false })).toBe("unchecked");
});
