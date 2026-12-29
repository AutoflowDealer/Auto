/** No amount of a bank statement loses a decimal, on the page, in its windows or in a file that was read (SCRUM-1207). */
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("../cash/__fixtures__/cashServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/match",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { NOW, server } from "../cash/__fixtures__/cashServer";
import { amountsIn, EXACT, everyAmount, expectExact, SHOWN } from "../cash/__fixtures__/everyAmount";
import { openPart } from "../cash/__fixtures__/openCash";
import { chosen, CHOSEN, found, FOUND, line, LINES, ours, REFUND, RETURNS, usualStatement } from "./__fixtures__/matchServer";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
  usualStatement();
  server.permissions = RETURNS;
  const one = line("one", EXACT);
  const several = line("several", -EXACT);
  Object.assign(server.answers, {
    [CHOSEN]: chosen({ balanceMinor: EXACT }),
    [LINES]: [
      one, several,
      line("done", EXACT, { status: "MATCHED", matchedJournalLineId: "j-9" }),
      line("back", EXACT, { status: "MATCHED", openingDepositRefundReturnEventId: "event" }),
      line("skipped", EXACT, { status: "IGNORED", ignoreReason: "Not ours" }),
    ],
    [FOUND]: [found(one, ours("j-1", "Rent")), found(several, ours("j-2", "Sale"), ours("j-3", "Fee"))],
    [REFUND]: { depositId: "dep", currency: "JOD", amountMinor: EXACT, reserved: false },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(["en", "ar"] as const)("%s", (locale) => {
  beforeEach(() => { state.locale = locale; });

  test("every line and the window of every action", async () => {
    expectExact(await everyAmount(() => openPart("match")), locale, [
      "MatchNext", "MatchDoOne", "MatchDoPick", "MatchDoSkip", "MatchDoUndo", "OpeningRefundRecordBankReturn", "OpeningRefundArchivedRecovery",
    ]);
  }, 60_000);

  test("the lines of a file before they are uploaded", async () => {
    await openPart("match");
    fireEvent.click(document.querySelector("main button[aria-haspopup]")!);
    const dialog = await screen.findByRole("dialog");
    const file = new File([`Date,Text,Amount\n2026-12-20,In,${SHOWN}\n2026-12-21,Out,-${SHOWN}\n`], "december.csv");
    fireEvent.change(dialog.querySelector('input[type="file"]')!, { target: { files: [file] } });
    await waitFor(() => expect(amountsIn(dialog)).toEqual([SHOWN, SHOWN]));
  }, 60_000);
});
