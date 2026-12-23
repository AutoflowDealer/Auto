/** SCRUM-1206: the deal page's decisions: whose turn it is, the server's answer wins, and no figure is made up. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { api } from "@/convex/_generated/api";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import type { DealCockpitData } from "../DealStagePresentation";

const reads = vi.hoisted(() => ({ answer: undefined as unknown }));
vi.mock("convex/react", () => ({
  useQueries: (queries: Record<string, unknown>) =>
    Object.fromEntries(Object.keys(queries).map((key) => [key, reads.answer])),
}));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import { banksOf, useSideRead } from "../useSideRead";
import { coveredChecks, handoverAnswer, waitingTurn, type WaitingOn } from "./dealHandoverAnswer";
import { dealJourney } from "./dealPageJourney";
import { dealMoneyView, dealProfit } from "./dealPageMoney";
import { financierTurn, reasonTurn } from "./dealStepWords";
import { useDealPageDecision, type DealDecision, type DealDecisionRead } from "./useDealPageDecision";

const t = (key: string): string => (dictionaries.en as Record<string, string>)[key] ?? key;
const money = (minor: number): string => `JOD ${minor}`;

beforeEach(() => {
  reads.answer = undefined;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const answered = (now: DealDecision["now"], blockers: DealDecision["blockers"] = []): DealDecisionRead => ({
  state: "ANSWERED",
  decision: { now, blockers, also: [] } as unknown as DealDecision,
});

describe("whether the car may leave", () => {
  test("only the server's own answer says ready", () => {
    expect(handoverAnswer(answered({ kind: "DO", action: "HAND_OVER" }))).toEqual({ kind: "READY" });
    expect(handoverAnswer(undefined)).toEqual({ kind: "NOT_COVERED" });
    expect(handoverAnswer({ state: "ANSWERED", decision: null })).toEqual({ kind: "NOT_COVERED" });
    expect(handoverAnswer(answered({ kind: "DO", action: "SEND" }))).toEqual({ kind: "NOT_COVERED" });
  });

  test("a read that failed or has not arrived is unchecked, never ready", () => {
    expect(handoverAnswer({ state: "FAILED" })).toEqual({ kind: "UNCHECKED", because: "FAILED" });
    expect(handoverAnswer({ state: "LOADING" })).toEqual({ kind: "UNCHECKED", because: "LOADING" });
  });

  test("a blocker beats a ready action, and a wait names its reasons", () => {
    expect(handoverAnswer(answered({ kind: "DO", action: "HAND_OVER" }, ["NOT_APPROVED"]))).toEqual({ kind: "UNKNOWN" });
    expect(
      handoverAnswer(answered({ kind: "WAIT", action: "HAND_OVER", waitingOn: "APPROVER", since: null }, ["NOT_APPROVED"])),
    ).toEqual({ kind: "STOPPED", waitingOn: "APPROVER", stops: ["NOT_APPROVED"] });
    expect([...coveredChecks(["CASH_HANDOVER_BALANCE_UNAPPROVED", "NOT_APPROVED"])]).toEqual(["CUSTOMER_BALANCE_COVERED"]);
  });

  test("everyone the server can wait on has a name in both languages", () => {
    const everyone: Record<WaitingOn, true> = {
      CUSTOMER: true, APPROVER: true, ACCOUNTING: true, HANDOVER_STAFF: true, SALES: true, REVIEWER: true,
      FINANCE_COMPANY: true, DOCUMENT_VERIFIER: true,
    };
    for (const waitingOn of Object.keys(everyone) as WaitingOn[]) {
      const key = waitingTurn((name) => name, waitingOn);
      expect(dictionaries.en).toHaveProperty(key);
      expect(dictionaries.ar).toHaveProperty(key);
    }
  });
});

describe("the server's reads", () => {
  const decision = () =>
    renderHook(() =>
      useDealPageDecision({
        orgId: "org_1" as Id<"organizations">,
        applicationId: "app_1" as Id<"financeApplications">,
        asOfDay: "2026-12-23",
        enabled: true,
      }),
    ).result.current;

  test("the decision is loading, failed or answered", () => {
    expect(decision()).toEqual({ state: "LOADING" });
    reads.answer = new Error("Server Error");
    expect(decision()).toEqual({ state: "FAILED" });
    reads.answer = null;
    expect(decision()).toEqual({ state: "ANSWERED", decision: null });
  });

  test("a failed side read has no data and says it failed; a skipped one has not failed", () => {
    const skipped = renderHook(() => useSideRead(api.applications.get, "skip"));
    expect(skipped.result.current).toEqual({ data: undefined, failed: false });
    reads.answer = new Error("Server Error");
    const failed = renderHook(() =>
      useSideRead(api.financeDealCosts.listCustodyBankOptions, { orgId: "org_1" as Id<"organizations">, currency: "JOD" }),
    );
    expect(failed.result.current).toEqual({ data: undefined, failed: true });
    expect(banksOf(failed.result.current)).toEqual({ banks: [], truncated: false, failed: true });
  });
});

const financed = {
  applicationId: "app_1",
  status: "APPROVED",
  dealKind: "FINANCED",
  stages: [],
  timeline: [],
  money: { customerInvoice: { state: "OPEN", outstandingMinor: null }, parties: [] },
} as unknown as DealCockpitData;

const overview = (profit: unknown, summary: Record<string, unknown> = {}) =>
  ({
    loading: false,
    data: {
      financialSummary: {
        profit,
        customerFirstPaymentMinor: null,
        approvedPurchaseAmountMinor: null,
        financier: { outstanding: { state: "UNKNOWN" }, receivedMinor: null, fundedPortionMinor: null },
        ...summary,
      },
    },
  }) as unknown as Parameters<typeof dealProfit>[1];

const view = (read: Parameters<typeof dealProfit>[1], deal: DealCockpitData = financed, overviewFailed = false) =>
  dealMoneyView({ deal, overview: read, overviewFailed, denominationUnusable: false, finished: false, money, t });

describe("money", () => {
  test("a withheld profit is WITHHELD and has no figure on the page", () => {
    const read = overview({ available: false, reason: "CostAccessRequired" });
    expect(dealProfit(financed, read)).toBe("WITHHELD");
    const result = view(read);
    expect(result.state === "READY" && result.cells.map((cell) => cell.id)).toEqual(["customer-owes", "customer-held", "financier"]);
  });

  test("a figure nobody can read is a word, never a zero", () => {
    const result = view(overview({ available: false, reason: "CostAccessRequired" }));
    expect(result.state === "READY" && result.cells.map((cell) => cell.value)).toEqual([
      { word: t("DealPageUnknown") },
      { word: t("DealPageUnknown") },
      { word: t("DealPageUnknown") },
    ]);
  });

  test("a failed, loading or hidden read shows no figures", () => {
    expect(view(undefined, financed, true)).toEqual({ state: "FAILED" });
    expect(view({ loading: true } as Parameters<typeof dealProfit>[1])).toEqual({ state: "LOADING" });
    expect(view(undefined, { ...financed, money: null } as DealCockpitData)).toEqual({ state: "HIDDEN" });
  });

  test("the finance company owes the amount the server sent", () => {
    const summary: Partial<FinancialSummaryData["financier"]> = {
      outstanding: { state: "OUTSTANDING", amountMinor: 900 } as FinancialSummaryData["financier"]["outstanding"],
    };
    const result = view(overview(undefined, { financier: { receivedMinor: null, fundedPortionMinor: null, ...summary } }));
    expect(result.state === "READY" && result.cells.find((cell) => cell.id === "financier")?.value).toEqual({ amount: "JOD 900" });
  });
});

describe("whose turn", () => {
  test("a known reason names its person, and an unknown one names nobody", () => {
    expect(reasonTurn(t, "HandoverNeedsPermission")).toBe(t("DealPageTurnSales"));
    expect(reasonTurn(t, "FinalizeNeedsPermission")).toBe(t("DealPageTurnAccountant"));
    expect(reasonTurn(t, "SomethingNew")).toBe(t("DealPageTurnBefore"));
  });

  test("the wait for the finance company is counted from when it began", () => {
    const sent = { ...financed, status: "UNDER_REVIEW", timeline: [{ toStatus: "UNDER_REVIEW", changedAt: 0 }] } as unknown as DealCockpitData;
    expect(financierTurn(sent, 3 * 86_400_000, t, "en")).toBe("Waiting for the finance company for 3 days");
    expect(financierTurn(sent, 0, t, "en")).toBe(t("DealPageTurnFinancier"));
  });

  test("nothing after a stop will happen", () => {
    const stages = [
      { key: "SALE_AGREED", state: "DONE" },
      { key: "CREDIT_DECISION", state: "STOPPED" },
      { key: "HANDOVER", state: "PENDING" },
      { key: "SETTLEMENT", state: "PENDING" },
    ];
    const journey = dealJourney({ dealKind: "FINANCED", status: "REJECTED", stages } as unknown as DealCockpitData);
    expect(journey.map((step) => step.state)).toEqual(["STOPPED", "NEVER", "NEVER", "NEVER"]);
  });
});
