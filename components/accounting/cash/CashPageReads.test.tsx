/** What the page of cash and banks says when a read is late, partial, capped or not this person's to see (SCRUM-1207). */
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

vi.mock("convex/react", async () => (await import("./__fixtures__/cashServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/cash",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import {
  account, ACCOUNTS, BOOKKEEPER, BOOKS, book, BOXES, countedBox, liquidity, MONEY, NOW, OWN_CURRENCY, SECOND, sentTo, server, session, transfer, TRANSFERS,
  usualDay,
} from "./__fixtures__/cashServer";
import { headline, lineOf, openPart, openRow, openWindow, page, press, type, windowGone, words } from "./__fixtures__/openCash";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const total = () => words(document.querySelector('[data-total="JOD"]'));
const DAY = 86_400_000;

test("cash that goes to the bank while the page is open is in one place only", async () => {
  const depositedAt = NOW + 60_000;
  const deposited = (until: number) => (until >= depositedAt ? 500_000 : 0);
  // As the server does it: the balances are read at its own time, and a time that was asked about is raised to two minutes ago at most.
  server.answers[BOOKS] = () => [book({ balanceMinor: 6_120_500 + deposited(Date.now()) })];
  server.answers[MONEY] = ({ asOf }: { asOf?: number }) => {
    const now = Date.now();
    const until = asOf === undefined ? now : Math.min(now, Math.max(now - 120_000, asOf));
    return liquidity(2_380_000 - deposited(until), 6_120_500 + deposited(until));
  };
  const view = await openPart();
  expect(words(lineOf("The cash box"))).toContain("2,380 JOD");
  view.changed(() => { vi.setSystemTime(depositedAt + 1_000); });
  expect(words(lineOf("Main account"))).toContain("6,620.500 JOD");
  expect(words(lineOf("The cash box"))).toContain("1,880 JOD");
  expect(total()).toContain("8,500.500 JOD");
});

describe("banks whose balances could not be read", () => {
  beforeEach(() => {
    server.answers[ACCOUNTS] = [account(), account({ _id: SECOND, name: "Savings", isReconciliationTarget: false })];
    server.answers[BOOKS] = new Error("down");
  });

  test("keep their lines, their details and what can be done to them", async () => {
    server.answers[MONEY] = new Error("down");
    await openPart();
    expect(headline()).toBe("We could not check the balances.");
    for (const name of ["Main account", "Savings"]) expect(words(lineOf(name))).toMatch(/Could not check ?Not known/);
    expect(() => lineOf("The bank accounts")).toThrow();
    const row = openRow("Savings");
    expect(words(row)).toContain("We could not read this balance.");
    expect(words(row)).toContain("4,000 JOD on 1 December");
    expect(within(row).getByRole("button", { name: "Match statements here: Savings" })).toBeTruthy();
    expect(within(openRow("Main account")).getByRole("link", { name: "Match the statement" })).toBeTruthy();
    const dialog = await openWindow(row, "Stop using it: Savings");
    press(dialog, "Stop using it");
    await windowGone();
    expect(sentTo("bankAccounts:deactivate")).toEqual([{ orgId: "org-a", bankAccountId: SECOND }]);
  });

  test("are left out of the figure together, not one by one", async () => {
    await openPart();
    expect(headline()).toBe("Our books show 2,380 JOD, without The bank accounts.");
  });

  test("a list of balances that names no bank does not hide the banks", async () => {
    server.answers[BOOKS] = [book({ bankAccountId: null, name: null, currency: null, balanceMinor: null, status: "UNATTRIBUTED_ACTIVITY" } as never)];
    await openPart();
    expect(words(lineOf("Savings"))).toContain("Not known");
    expect(() => lineOf("The bank accounts")).toThrow();
  });
});

describe("the count of the box", () => {
  test.each([
    [[], null],
    [[countedBox({ status: "APPROVED" })], null],
    [[session()], "Open, not counted"],
    [[session({ status: "COUNTING" })], "Being counted"],
    [[countedBox()], "Counted, waiting for approval"],
  ])("says nothing of today to someone who cannot read the dealership's time zone (%#)", async (boxes, state) => {
    server.permissions = BOOKKEEPER;
    server.answers[BOXES] = boxes;
    await openPart();
    const line = words(lineOf("The cash box"));
    if (state) expect(line).toContain(state);
    else expect(line).not.toMatch(/ounted|check/);
    expect(words(page())).not.toMatch(/today/i);
  });

  test("is not said to be missing when only the latest boxes were sent", async () => {
    server.answers[BOXES] = Array.from({ length: 200 }, (_, place) =>
      countedBox({ _id: `day-${place}`, status: "APPROVED", openedAt: NOW - (place + 2) * DAY, closedAt: NOW - (place + 2) * DAY } as never));
    await openPart();
    expect(words(lineOf("The cash box"))).not.toContain("Not counted today yet");
  });
});

describe("a new bank's currency, for someone who may not read the settings", () => {
  const add = async () => {
    server.permissions = BOOKKEEPER;
    await openPart();
    const dialog = await openWindow(document.querySelector("main")!, "Add a bank account");
    type(dialog, /Account name/, "Receiving bank");
    type(dialog, /^Balance/, "12.34");
    press(dialog, "Add it");
    return dialog;
  };
  test.each([["USD", 1_234], ["JOD", 12_340]])("is the dealership's own: %s", async (currency, openingBalanceMinor) => {
    server.answers[OWN_CURRENCY] = currency;
    await add();
    await windowGone();
    expect(sentTo("bankAccounts:create")).toMatchObject([{ currency, openingBalanceMinor }]);
  });
  test.each([
    ["is still read", undefined, "Reading the dealership's currency"],
    ["could not be read", new Error("down"), "We could not read the dealership's currency"],
  ])("is empty while it %s, and nothing is sent", async (_, answer, reason) => {
    server.answers[OWN_CURRENCY] = answer;
    const dialog = await add();
    await waitFor(() => expect(words(dialog)).toContain("Write the three letters of its currency"));
    expect(words(dialog)).toContain(reason);
    expect((within(dialog).getByLabelText(/^Currency/) as HTMLInputElement).value).toBe("");
    expect(server.sent).toEqual([]);
  });

  /** A window filled in under one currency, and the dealership's currency changed before the press. */
  const changedMeanwhile = async (before: string, now: string, own?: string) => {
    server.permissions = BOOKKEEPER;
    server.answers[OWN_CURRENCY] = before;
    const view = await openPart();
    const dialog = await openWindow(document.querySelector("main")!, "Add a bank account");
    type(dialog, /Account name/, "Receiving bank");
    // Key by key: the same letters at once over the ones that stand there would not be a change.
    for (const written of own ? ["", own] : []) type(dialog, /^Currency/, written);
    type(dialog, /^Balance/, "12.34");
    view.changed(() => { server.answers[OWN_CURRENCY] = now; });
    press(dialog, "Add it");
    return dialog;
  };
  test.each([["USD", "JOD", 12_340], ["JOD", "USD", 1_234]])(
    "that changes from %s to %s under a written balance is sent only after a second press",
    async (before, now, openingBalanceMinor) => {
      const dialog = await changedMeanwhile(before, now);
      await waitFor(() => expect(words(dialog)).toContain(
        `The dealership's currency was ${before} when you wrote the amount, and it is ${now} now. Nothing was sent.`));
      expect((within(dialog).getByLabelText(/^Currency/) as HTMLInputElement).value).toBe(now);
      expect(server.sent).toEqual([]);
      press(dialog, "Add it");
      await windowGone();
      expect(sentTo("bankAccounts:create")).toMatchObject([{ currency: now, openingBalanceMinor }]);
    },
  );
  test("does not touch a currency that somebody wrote", async () => {
    await changedMeanwhile("USD", "JOD", "USD");
    await windowGone();
    expect(sentTo("bankAccounts:create")).toMatchObject([{ currency: "USD", openingBalanceMinor: 1_234 }]);
  });
});

test("the keyboard keeps its place when the button for older transfers goes", async () => {
  server.answers[TRANSFERS] = ({ cursor }: { cursor?: string }) => ({ transfers: [transfer()], nextCursor: cursor ? null : "older-1" });
  await openPart();
  const older = screen.getByRole("button", { name: "Older transfers" });
  older.focus();
  press(page(), "Older transfers");
  expect(screen.queryByRole("button", { name: "Older transfers" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Transfers between the box and the banks" }));
});
