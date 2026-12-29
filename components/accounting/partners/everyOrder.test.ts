// @vitest-environment node
/** The rules that all three money windows run, in every order of a small set of events (SCRUM-1207). */
import { expect, test } from "vitest";
import { walkEveryOrder, type Rules, type Typed } from "./__fixtures__/everyOrder";
import { begin, edited, NOTHING_KEPT, repeatsLost, stillTrue, toldNow, type Kept, type Told } from "./lateAnswer";

type Draft = Kept & Typed;
const empty: Draft = { ...NOTHING_KEPT, amount: "", notes: "" };
const rules: Rules<Draft, Told> = {
  empty,
  edit: edited,
  repeats: repeatsLost,
  review: toldNow,
  stands: stillTrue,
  begin: ({ review, command, lostKeys, intent, key, onDraft }) => begin({ command, lostKeys, intent, key, told: review, onDraft }, empty),
};

test.each([
  { window: "money", depth: 14, sends: 4 },
  { window: "settlement", depth: 11, sends: 4 },
] as const)("no order of events for one $window draft records twice, loses a key or empties another draft", (walk) => {
  const { wrong, states } = walkEveryOrder(rules, walk);
  expect(wrong).toEqual({});
  // A walk that stops early would also find nothing.
  expect(states).toBeGreaterThan(1000);
}, 600_000);
