/**
 * SCRUM-1207: whoever or whatever was chosen from a list stays chosen, shown and sent, when a later read of that list
 * fails. Through the page's real address. The rules are in docs/adr/2026-12-28-scrum1207-expenses.md.
 */
import { cleanup, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { CARS, NOW, server, TEAM, usualDay } from "./__fixtures__/expensesServer";
import {
  dialog, field, fill, main, openPage, openRow, openWindow, pick, press, settled, unfold, windowGone, words,
} from "./__fixtures__/openExpenses";

vi.mock("convex/react", async () => (await import("./__fixtures__/expensesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/expenses",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: vi.fn(),
}));

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualDay();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const moreDetails = () => unfold(within(dialog()).getByText("More details").closest("details")!);
const payers = () => [...(field("Who paid") as unknown as HTMLSelectElement).options].map(words);
const chosenPayer = () => words((field("Who paid") as unknown as HTMLSelectElement).selectedOptions[0] ?? null);
const sent = () => server.sent.map(({ name, args }) => [name, args.payerId, args.vehicleId, args.costBearer]);

const TRIES = [
  { way: "recording", title: "", act: "Record an expense", ok: "Record it", command: "expenses:create" },
  { way: "editing", title: "Electricity", act: "Edit", ok: "Save", command: "expenses:update" },
  { way: "paying", title: "Electricity", act: "Pay it", ok: "Record the payment", command: "expenses:update" },
] as const;
async function openTry({ way, title, act }: (typeof TRIES)[number]) {
  const page = openPage();
  await settled();
  await openWindow(way === "recording" ? main() : openRow(title), act);
  if (way === "recording") {
    fill("What was it for?", "Water");
    fill("How much? (JOD)", "12");
  } else {
    pick("Cash box");
  }
  return page;
}

describe("the person who paid", () => {
  test.each(TRIES)("$way keeps and sends the one chosen before the team could not be read", async (one) => {
    const page = await openTry(one);
    if (one.way !== "paying") moreDetails();
    fill("Who paid", "user-3");
    page.changed(() => (server.answers[TEAM] = new Error("read failed")));
    expect(words(within(dialog()).getByRole("alert"))).toContain("We could not read the team");
    expect([chosenPayer(), payers()]).toEqual(["Lina", ["Not written", "Lina"]]);
    press(dialog(), one.ok);
    await windowGone();
    expect(sent()).toEqual([[one.command, "user-3", undefined, undefined]]);
  });

  test("whoever is stored on it stays among them beside the one chosen, and can be chosen again", async () => {
    const page = openPage();
    await settled();
    await openWindow(openRow("Brake pads"), "Edit");
    fill("Who paid", "user-3");
    page.changed(() => (server.answers[TEAM] = new Error("read failed")));
    expect([chosenPayer(), payers()]).toEqual(["Lina", ["Not written", "Sami", "Lina"]]);
    fill("Who paid", "user-2");
    expect(chosenPayer()).toBe("Sami");
    press(dialog(), "Save");
    await windowGone();
    expect(sent()).toEqual([["expenses:update", "user-2", undefined, undefined]]);
  });

  test("nobody is sent when that was the last choice", async () => {
    const page = await openTry(TRIES[2]);
    fill("Who paid", "user-3");
    fill("Who paid", "none");
    page.changed(() => (server.answers[TEAM] = new Error("read failed")));
    expect([chosenPayer(), payers()]).toEqual(["Not written", ["Not written"]]);
    press(dialog(), "Record the payment");
    await windowGone();
    expect(sent()).toEqual([["expenses:update", null, undefined, undefined]]);
  });
});

describe("the car it was for", () => {
  const chooseCamry = async () => {
    fill("For which car?", "camry");
    fireEvent.click(await within(dialog()).findByRole("button", { name: /^2023 Toyota Camry/ }));
  };
  const lose = (page: Awaited<ReturnType<typeof openTry>>) => {
    page.changed(() => (server.answers[CARS] = new Error("read failed")));
    expect(words(within(dialog()).getByRole("alert"))).toContain("We could not read the cars");
  };

  test.each([TRIES[0], TRIES[1]])("$way keeps and sends the one chosen before the cars could not be read", async (one) => {
    const page = await openTry(one);
    await chooseCamry();
    lose(page);
    expect(within(dialog()).getByRole("button", { name: "Remove 2023 Toyota Camry" })).toBeTruthy();
    // What was known about it stays too: it is a supplier's car, so who bears the cost can still be answered.
    pick("The supplier");
    expect(words(dialog())).toContain("Once it is paid, the car's supplier owes it back to us.");
    press(dialog(), one.ok);
    await windowGone();
    expect(sent()).toEqual([[one.command, one.way === "editing" ? null : undefined, "car-9", "SUPPLIER"]]);
  });

  test("paying one that has a car names it and leaves it as it is", async () => {
    const page = openPage();
    await settled();
    await openWindow(openRow("Tow truck"), "Pay it");
    pick("Cash box");
    lose(page);
    expect(words(dialog())).toContain("2021 Kia Sportage");
    press(dialog(), "Record the payment");
    await windowGone();
    expect(sent()).toEqual([["expenses:update", null, undefined, undefined]]);
  });
});
