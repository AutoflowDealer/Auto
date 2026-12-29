/** No amount of this page or its windows loses a decimal, with a stored symbol that is not a currency code (SCRUM-1207). */
import { cleanup, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ locale: "en" as "en" | "ar" }));
vi.mock("convex/react", async () => (await import("./__fixtures__/prepaidServer")).prepaidReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/prepaid",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { amountsIn, EXACT, everyAmount, expectExact, SHOWN } from "../cash/__fixtures__/everyAmount";
import { openPart, openRow, openWindow, press, type } from "../cash/__fixtures__/openCash";
import { calmDay, COMPARED, compared, correction, CORRECTIONS, cost, COSTS, MOST_TAX, NOW, request, REQUESTS, server } from "./__fixtures__/prepaidServer";

const TWICE = EXACT * 2;
beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: (key: string) => (key === "autoflow-locale" ? state.locale : null), setItem: vi.fn() });
  calmDay();
  Object.assign(server.answers, {
    [COSTS]: [cost({
      totalMinor: TWICE, recognizedMinor: EXACT, dueMinor: TWICE, postedMinor: EXACT, pendingMinor: EXACT, failedMinor: EXACT,
      pendingCorrectionMinor: EXACT, failedCorrectionMinor: EXACT,
    })],
    [REQUESTS]: [request({ refundMinor: EXACT, refundTaxMinor: EXACT, writeOffMinor: EXACT, refundPaymentMethod: "CASH" })],
    [CORRECTIONS]: [correction({ refundMinor: EXACT, refundTaxMinor: EXACT, writeOffMinor: EXACT })],
    [COMPARED]: compared(TWICE, EXACT),
    [MOST_TAX]: EXACT,
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test.each(["en", "ar"] as const)("%s: the page and every window show each amount up to its last digit", async (locale) => {
  state.locale = locale;
  expectExact(await everyAmount(() => openPart("prepaid")), locale, ["AheadApprove", "AheadRefuse"]);
}, 60_000);

test("the limits that a correction names are exact too", async () => {
  state.locale = "en";
  await openPart("prepaid");
  const dialog = await openWindow(openRow("Showroom insurance"), /^Money came back/);
  for (const part of ["Money came back", "It is no longer useful"]) fireEvent.click(within(dialog).getByText(part));
  type(dialog, /How much tax/, "316.855");
  type(dialog, /How much to write off/, "316.855");
  press(dialog, "Send it for approval");
  const refusals = (await within(dialog).findAllByRole("alert")).flatMap((alert) => amountsIn(alert));
  expect(refusals).toEqual([SHOWN, SHOWN]);
  expect(new Set(amountsIn(dialog))).toEqual(new Set([SHOWN]));
});
