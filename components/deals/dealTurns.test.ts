import { describe, expect, test } from "vitest";
import { dealRowFor } from "./dealTestRows";
import { dealMatcher, dealNeed, dealsHeadline, dealTurn, groupByTurn } from "./dealTurns";

const t = (key: string) => key;
const ours = dealRowFor();
const others = dealRowFor({ key: "o", reason: "AWAITING_DECISION", waitingOn: "OTHERS" });
const unknown = dealRowFor({ key: "u", reason: null, waitingOn: "NONE", statusTone: "neutral" });
const closed = dealRowFor({ key: "c", reason: null, waitingOn: "NONE", statusTone: "done", statusLabel: "Closed" });

describe("whose turn a deal is comes from what was served", () => {
  test("a stated turn, no stated turn, and a finished deal", () => {
    expect([ours, others, unknown, closed].map(dealTurn)).toEqual(["OURS", "OTHERS", "UNKNOWN", "CLOSED"]);
    expect(dealTurn({ ...closed, statusTone: "stopped" })).toBe("CLOSED");
  });

  test("a completed sale whose application was not served is not called finished", () => {
    expect(dealTurn({ ...closed, applicationUnread: true })).toBe("UNKNOWN");
    expect(dealNeed({ ...closed, applicationUnread: true }, t)).toBe("DealsNeedUnknown");
  });

  test("no reason is invented: the row says that the records do not say", () => {
    expect(dealNeed(unknown, t)).toBe("DealsNeedUnknown");
    expect(dealNeed(ours, t)).toBe("DealsNeedHandover");
    expect(dealNeed(closed, t)).toBe("Closed");
  });

  test("money first inside a group, then the latest", () => {
    const cash = dealRowFor({ key: "cash", reason: "CASH_PENDING", since: 9 });
    const deposit = dealRowFor({ key: "deposit", reason: "DEPOSIT_PENDING", since: 1 });
    const older = dealRowFor({ key: "older", reason: "CASH_PENDING", since: 2 });
    expect(groupByTurn([older, cash, deposit]).OURS.map((row) => row.key)).toEqual(["deposit", "cash", "older"]);
  });
});

describe("the headline gives a total only when everything was read", () => {
  test("some are ours", () => {
    expect(dealsHeadline(groupByTurn([ours, others]), true)).toEqual({ family: "DealsHeadOurs", count: 1, calm: false });
    expect(dealsHeadline(groupByTurn([ours, others]), false)).toEqual({ family: "DealsHeadOursLoaded", count: 1, calm: false });
  });

  test("none is ours: good news only when all was read and nothing is unclear", () => {
    expect(dealsHeadline(groupByTurn([others]), true)).toEqual({ family: "DealsHeadNoneOurs", count: 0, calm: true });
    expect(dealsHeadline(groupByTurn([closed]), true)).toEqual({ family: "DealsHeadAllClosed", count: 0, calm: true });
    expect(dealsHeadline(groupByTurn([others, unknown]), true)).toEqual({ family: "DealsHeadUnsure", count: 1, calm: false });
    for (const rows of [[others], [closed], [unknown], []]) {
      expect(dealsHeadline(groupByTurn(rows), false)).toEqual({ family: "DealsHeadNoneLoaded", count: 0, calm: false });
    }
  });
});

test("a deal number matches exactly, typed any way staff say it; names match in part (SCRUM-808)", () => {
  const numbered = dealRowFor({ dealNumber: 123 });
  const longer = dealRowFor({ dealNumber: 1234, customerName: "Other" });
  for (const typed of ["123", "D-000123", "١٢٣"]) {
    expect([numbered, longer].map(dealMatcher(typed))).toEqual([true, false]);
  }
  expect([numbered, longer].map(dealMatcher("2024"))).toEqual([true, true]);
  expect([numbered, longer].map(dealMatcher("  OTHER "))).toEqual([false, true]);
  expect([numbered, longer].map(dealMatcher("  "))).toEqual([true, true]);
});
