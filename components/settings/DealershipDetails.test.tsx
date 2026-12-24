/**
 * SCRUM-1207: the dealership details page sends only what was changed. Real page, dialog and English
 * words; only the server is replaced.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import GeneralPage from "@/app/(dashboard)/[orgId]/settings/general/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const en: Record<string, string> = dictionaries.en;
const server = vi.hoisted(() => ({
  settings: undefined as Record<string, unknown> | null | undefined,
  sent: [] as [string, unknown][],
  answer: async (): Promise<unknown> => null,
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: () => server.settings,
    useMutation: (ref: never) => (args: unknown) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/general" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key }),
}));

beforeEach(() => {
  server.sent = [];
  server.answer = async () => null;
  server.settings = {
    currency: "JOD", currencySymbol: "د.أ", dealershipName: "Example", dealershipPhone: "06 000", dealershipPhones: ["07 1"],
    vatRate: 16, reservationHoldDays: 5, primaryColor: "#123456", country: "Jordan", timezone: "Asia/Amman",
    enabledPaymentTypes: ["CASH", "INSTALLMENT"], approvalThresholdEnabled: true, approvalMinProfitPercent: 4,
  };
});
afterEach(cleanup);

/** By its label, with or without "(optional)" after it. */
const field = (key: string) =>
  screen.getByLabelText((label) => [en[key], `${en[key]} ${en.WorkOptional}`].includes(label), { selector: "input, select, textarea" }) as HTMLInputElement;
const type = (key: string, value: string) => fireEvent.change(field(key), { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: en.SetDetSave }));
const dialog = () => within(screen.getByRole("dialog"));
const confirm = () => fireEvent.click(dialog().getByRole("button", { name: en.SetDetCurrencyOk }));
/** Everything sent, without the account it goes to. */
const sent = () => server.sent.map(([name, args]) => {
  const { orgId, ...changes } = args as Record<string, unknown>;
  expect([name, orgId]).toEqual(["orgSettings:upsert", "org-a"]);
  return changes;
});
const settled = () => waitFor(() => expect(screen.getByRole("button", { name: en.SetDetSave })).toHaveProperty("disabled", false));

describe("only what changed is sent", () => {
  test.each([
    ["the phone", "SetDetPhone", "07 000", { dealershipPhone: "07 000" }],
    ["the phone taken away", "SetDetPhone", "", { dealershipPhone: "" }],
    ["the other phones taken away", "SetDetPhones", "", { dealershipPhones: [] }],
    ["the tax, in Arabic digits", "SetDetTax", "١٥", { vatRate: 15 }],
    ["a tax of 0", "SetDetTax", "0", { vatRate: 0 }],
    ["the lowest profit switched off", "SetDetLowest", "", { approvalThresholdEnabled: false }],
    ["the country, with its clock", "SetDetCountry", "Saudi Arabia", { country: "Saudi Arabia", timezone: "Asia/Riyadh" }],
  ])("%s", async (_name, key, value, changes) => {
    render(<GeneralPage />);
    type(key, value);
    save();
    await waitFor(() => expect(sent()).toEqual([changes]));
    await settled();
  });
  test("a text that saves the same sends nothing", async () => {
    render(<GeneralPage />);
    type("SetDetPhone", " 06 000 ");
    type("SetDetPhones", "07 1\n\n");
    save();
    await settled();
    expect(server.sent).toEqual([]);
  });
});

test("nothing can be saved before the settings arrive", () => {
  server.settings = undefined;
  render(<GeneralPage />);
  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.queryAllByRole("textbox")).toEqual([]);
});

test("an unknown stored country, clock and colour are shown, and not sent", async () => {
  server.settings = { ...server.settings, country: "Peru", timezone: "America/Lima", primaryColor: "#ABCDEF" };
  render(<GeneralPage />);
  expect(field("SetDetCountry").value).toBe("Peru");
  expect(field("SetDetClock").value).toBe("America/Lima");
  expect((screen.getByLabelText(/#ABCDEF/) as HTMLInputElement).checked).toBe(true);
  type("SetDetPhone", "07 000");
  save();
  await waitFor(() => expect(sent()).toEqual([{ dealershipPhone: "07 000" }]));
  await settled();
});

test.each([
  ["the tax emptied", "SetDetTax", "", "SetDetKeepNumber"],
  ["a tax over 100", "SetDetTax", "101", "SetDetNeedPercent"],
  ["the days emptied", "SetDetHold", "", "SetDetKeepNumber"],
  ["half a day", "SetDetHold", "1.5", "SetDetNeedDays"],
  ["no days", "SetDetHold", "0", "SetDetNeedDays"],
  ["the name emptied", "SetDetName", " ", "SetDetNeedName"],
])("%s is refused on the form, and the keyboard goes there", async (_name, key, value, reason) => {
  render(<GeneralPage />);
  type(key, value);
  save();
  expect((await screen.findByRole("alert")).textContent).toBe(en[reason]);
  expect(server.sent).toEqual([]);
  expect(document.activeElement).toBe(field(key));
});

test("a field a colleague changed meanwhile is not overwritten without knowing it", async () => {
  const { rerender } = render(<GeneralPage />);
  type("SetDetPhone", "07 000");
  server.settings = { ...server.settings, dealershipPhone: "06 999", dealershipAddress: "New street" };
  rerender(<GeneralPage />);
  expect(field("SetDetAddress").value).toBe("New street");
  save();
  expect((await screen.findByRole("alert")).textContent).toContain("06 999");
  expect(server.sent).toEqual([]);
  save();
  await waitFor(() => expect(sent()).toEqual([{ dealershipPhone: "07 000" }]));
  await settled();
});

test("a second press while it saves does nothing, and a refusal keeps what was typed", async () => {
  let refuse = (_error: unknown) => {};
  server.answer = () => new Promise((_done, fail) => { refuse = fail; });
  render(<GeneralPage />);
  type("SetDetPhone", "07 000");
  const form = field("SetDetPhone").closest("form")!;
  fireEvent.submit(form);
  fireEvent.submit(form);
  expect(server.sent).toHaveLength(1);
  refuse(new ConvexError("Not today."));
  expect((await screen.findByRole("alert")).textContent).toContain("Not today.");
  expect(field("SetDetPhone").value).toBe("07 000");
});

describe("the currency", () => {
  test("goes out only after the question, with its symbol and the other changes", async () => {
    render(<GeneralPage />);
    type("SetDetCurrency", "SAR");
    type("SetDetPhone", "07 000");
    save();
    expect(dialog().getByText(new RegExp(en.SetDetCurrencyAlso))).toBeTruthy();
    expect(server.sent).toEqual([]);
    confirm();
    await waitFor(() => expect(sent()).toEqual([{ currency: "SAR", currencySymbol: "ر.س", dealershipPhone: "07 000" }]));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  test("refused: said in the dialog, and what was typed stays", async () => {
    server.answer = async () => {
      throw new ConvexError("The organization currency cannot be changed after financial records exist — and more.");
    };
    render(<GeneralPage />);
    type("SetDetCurrency", "SAR");
    type("SetDetPhone", "07 000");
    save();
    confirm();
    expect((await dialog().findByRole("alert")).textContent).toContain(en.SetDetCurrencyLocked);
    fireEvent.click(dialog().getByRole("button", { name: en.WorkBack }));
    expect([field("SetDetCurrency").value, field("SetDetPhone").value]).toEqual(["SAR", "07 000"]);
  });
});
