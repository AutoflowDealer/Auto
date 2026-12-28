/**
 * SCRUM-1207: the special orders page. Real page, windows and English words; only the server is replaced,
 * so a test sees what a person sees and what the server is sent.
 */
import { afterEach, beforeAll, beforeEach, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

import { SourcingClient } from "@/app/(dashboard)/[orgId]/sourcing/client";
import { dictionaries } from "@/lib/i18n/dictionaries";

const ORDERS = "sourcingPayables:listPipeline";
const ACCOUNTS = "sourcingPayables:list";
const COSTS = "supplierCostRecoveries:list";
const PAY_BANKS = "sourcingPayables:listPaymentBankOptions";
const COST_BANKS = "supplierCostRecoveries:listReceiptBankOptions";
const SETTINGS = "orgSettings:get";
const MEMBERSHIP = "memberships:getMyMembership";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  asked: [] as [string, unknown][],
  sent: [] as [string, Record<string, unknown>][],
  told: [] as string[],
  locale: "en" as "en" | "ar",
  answer: (): Promise<unknown> => Promise.resolve(null),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: unknown) => {
    const name = getFunctionName(ref);
    server.asked.push([name, args]);
    return server.rows[name];
  };
  return {
    useQuery: (ref: never, args: unknown) => (args === "skip" ? undefined : read(ref, args)),
    useQueries: (asked: Record<string, { query: never; args: unknown }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query, args }]) => [key, read(query, args)])),
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (text: string) => server.told.push(text), error: (text: string) => server.told.push(text) },
}));
vi.mock("@/components/layout/OptionalWidgetBoundary", () => ({ reportWidgetError: () => {} }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: server.locale,
    isRtl: server.locale === "ar",
    t: (key: string) => (dictionaries[server.locale] as Record<string, string>)[key] ?? key,
  }),
}));

const words = dictionaries.en;
const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;

const order = (more: object = {}) => ({
  _id: "v1", vehicleDesc: "2021 Kia Sorento", vin: "KNAPH81BDM5000001", status: "SOURCED", arrivedAt: null, hasArrived: false,
  isHeld: true, sourcedFromName: "Tariq Motors", sourceCost: 14200, sellingPrice: 17777, customerName: "Basel Haddad",
  depositTotal: 500, daysWaiting: 3, ...more,
});
const account = (more: object = {}) => ({
  _id: "p1", orgId: "org-a", vehicleId: "v9", saleId: "s1", supplierId: "sup1", sourcedFromName: "Zaid Cars", amountDue: 9250.5,
  settlementAmountMinor: 9250500, currency: "JOD", status: "PENDING", createdAt: NOW - 6 * DAY, vehicleDesc: "2020 Toyota Camry",
  vehicleVin: "JTNB11HK803000002", customerName: "Rana Saleh", paidByName: null, daysOutstanding: 6, vatReclassAllowed: false, ...more,
});
const cost = (more: object = {}) => ({
  _id: "c1", vehicleId: "v5", expenseId: "e1", sourcedFromName: "Nour Trading", currency: "JOD", amountDueMinor: 500000,
  amountRecoveredMinor: 120000, remainingMinor: 380000, status: "PARTIALLY_RECOVERED", sourcePostingState: "POSTED",
  expenseTitle: "New tyres", vehicleLabel: "2019 Honda Accord", createdAt: NOW - 9 * DAY, ...more,
});
const bank = (more: object = {}) => ({ _id: "b1", name: "Operating", currency: "JOD", ...more });

const ALL_OF_IT = ["view:finance", "view:cost_price", "manage:finance", "edit:vehicles", "view:vehicles", "view:sales"];
const may = (...permissions: string[]) => {
  server.rows[MEMBERSHIP] = { permissions, isSystemOwnerRole: false };
};
const mayNot = (...refused: string[]) => may(...ALL_OF_IT.filter((one) => !refused.includes(one)));
const orders = (...rows: object[]) => { server.rows[ORDERS] = rows; };
const accounts = (...rows: object[]) => { server.rows[ACCOUNTS] = rows; };
const costs = (items: object[], complete = true) => { server.rows[COSTS] = { items, complete }; };

beforeAll(() => {
  // Radix Select needs these in jsdom.
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  server.asked = [];
  server.sent = [];
  server.told = [];
  server.locale = "en";
  server.answer = () => Promise.resolve(null);
  server.rows = {
    [SETTINGS]: { currency: "JOD", timezone: "Asia/Amman" },
    [PAY_BANKS]: { banks: [bank()], truncated: false },
    [COST_BANKS]: { banks: [bank()], truncated: false },
  };
  may(...ALL_OF_IT);
  orders();
  accounts();
  costs([]);
});
afterEach(cleanup);

const settle = () => act(async () => {});
/** Opens the page. What it returns shows the page again after the server's rows changed. */
const open = () => {
  const view = render(<SourcingClient />);
  return { look: () => view.rerender(<SourcingClient />) };
};
/** What a person reads: without the marks that keep a name in its own direction. */
const read = (element: Element | null) => (element?.textContent ?? "").replaceAll(/[\u2066-\u2069]/g, "").replaceAll(/\s+/g, " ").trim();
const page = () => read(document.body);
const top = () => read(document.getElementById("orders-now")?.closest("section") ?? null);
const lineOf = (name: string): HTMLElement => {
  const line = [...document.querySelectorAll("li")].find((item) => item.querySelector("details, h3") && read(item).includes(name));
  if (!line) throw new Error(`No line for ${name}`);
  return line;
};
/** Opens a line or a closed part of the page. */
const unfold = async (element: Element | null | undefined) => {
  // A line of the finished orders is itself inside a part that opens, so its own comes first.
  const part = element?.querySelector("details") ?? element?.closest("details");
  const summary = part?.querySelector("summary");
  if (!part || !summary) throw new Error("Nothing to open");
  fireEvent.click(summary);
  // jsdom says that it opened only a timer later.
  fireEvent(part, new Event("toggle"));
  await settle();
};
/** The cars that a list on the page shows, from top to bottom. */
const cars = () =>
  [...document.querySelectorAll("section[aria-labelledby^='orders-'] li summary")].map((line) => read(line.querySelector("bdi")));
const openLine = async (name: string) => {
  await unfold(lineOf(name));
  return within(lineOf(name));
};
const openPart = (title: string) => unfold(screen.getByText(title));
const dialog = () => within(screen.getByRole("dialog"));
type Place = { getByRole: typeof screen.getByRole };
const press = (where: Place, name: string) => fireEvent.click(where.getByRole("button", { name }));
const buttons = () => screen.queryAllByRole("button").map(read);
const write = (label: string, value: string) =>
  fireEvent.change(dialog().getByLabelText((text) => text.startsWith(label)), { target: { value } });
/** Takes one from a list that draws its own button. */
const pick = (label: string, option: string) => {
  fireEvent.keyDown(dialog().getByRole("combobox", { name: label }), { key: "Enter", code: "Enter" });
  fireEvent.keyDown(screen.getByRole("option", { name: option }), { key: "Enter", code: "Enter" });
};

export {
  ORDERS, ACCOUNTS, COSTS, PAY_BANKS, COST_BANKS, SETTINGS, server, words, NOW, DAY, order, account, cost, bank, may, mayNot, orders,
  accounts, costs, open, settle, read, page, top, cars, lineOf, openLine, openPart, dialog, press, buttons, write, pick,
};
