/**
 * SCRUM-1207: the dealership details page sends only what was changed. Real page, dialog and English
 * words; only the server is replaced.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import GeneralPage from "@/app/(dashboard)/[orgId]/settings/general/page";
import { DEFAULT_SETTINGS } from "@/convex/orgSettings";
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
  await waitFor(() => expect(document.activeElement).toBe(field(key)));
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

test("the limit kept while its approval is off is not overwritten without knowing it", async () => {
  server.settings = { ...server.settings, approvalThresholdEnabled: false };
  const { rerender } = render(<GeneralPage />);
  type("SetDetLowest", "5");
  server.settings = { ...server.settings, approvalMinProfitPercent: 7 };
  rerender(<GeneralPage />);
  save();
  expect((await screen.findByRole("alert")).textContent).toContain("It is now: \u2068off (the saved limit is 7%)\u2069.");
  expect(server.sent).toEqual([]);
  save();
  await waitFor(() => expect(sent()).toEqual([{ approvalThresholdEnabled: true, approvalMinProfitPercent: 5 }]));
  await settled();
});

test.each([
  ["the approval, switched off without a limit", { approvalThresholdEnabled: true, approvalMinProfitPercent: undefined }, { approvalThresholdEnabled: false }],
  ["a way of selling the form has no word for", {}, { enabledPaymentTypes: ["CASH", "INSTALLMENT", "TRADE_IN"] }],
])("%s, is not overwritten without knowing it", async (_name, before, theirs) => {
  server.settings = { ...server.settings, ...before };
  const { rerender } = render(<GeneralPage />);
  type("SetDetLowest", "5");
  fireEvent.click(screen.getByLabelText(en.SetDetHow_cash));
  server.settings = { ...server.settings, ...theirs };
  rerender(<GeneralPage />);
  save();
  expect(await screen.findAllByRole("alert")).toHaveLength(1);
  expect(server.sent).toEqual([]);
  save();
  await waitFor(() => expect(sent()).toEqual([
    { enabledPaymentTypes: ["CASH"], approvalThresholdEnabled: true, approvalMinProfitPercent: 5 },
  ]));
  await settled();
});

test("the first settings saved elsewhere, with what the server uses by itself, stop no save here", async () => {
  server.settings = null;
  const { rerender } = render(<GeneralPage />);
  type("SetDetLowest", "5");
  type("SetDetCurrency", "SAR");
  fireEvent.click(screen.getByLabelText(en.SetDetHow_cash));
  server.settings = { ...DEFAULT_SETTINGS };
  rerender(<GeneralPage />);
  save();
  confirm();
  await waitFor(() => expect(sent()).toEqual([
    { currency: "SAR", currencySymbol: "ر.س", enabledPaymentTypes: ["CASH"], approvalThresholdEnabled: true, approvalMinProfitPercent: 5 },
  ]));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("what a colleague chose is said by its name, never by its code", async () => {
  const { rerender } = render(<GeneralPage />);
  fireEvent.click(screen.getByLabelText(en.SetDetHow_cash));
  fireEvent.click(screen.getByLabelText(en.SetDetColour_navy));
  type("SetDetCurrency", "SAR");
  type("SetDetCountry", "Kuwait");
  server.settings = {
    ...server.settings, enabledPaymentTypes: ["INSTALLMENT"], primaryColor: "#2C664C", currency: "AED", country: "United Arab Emirates", timezone: "Asia/Dubai",
  };
  rerender(<GeneralPage />);
  save();
  const said = (await screen.findAllByRole("alert")).map((alert) => alert.textContent).join("\n");
  for (const name of [en.SetDetHow_finance, en.SetDetColour_green, en.SetDetCurrency_AED, `${en.SetDetCountry_AE}\u2069.`, `${en.SetDetCountry_AE} time`]) {
    expect(said).toContain(name);
  }
  expect(said).not.toMatch(/: \u2068(finance|#2C664C|AED|United Arab Emirates|Asia\/Dubai)\u2069/);
});

test("another country and back again brings back the stored clock", async () => {
  server.settings = { ...server.settings, timezone: "America/Lima" };
  render(<GeneralPage />);
  type("SetDetCountry", "Saudi Arabia");
  type("SetDetCountry", "Jordan");
  expect(field("SetDetClock").value).toBe("America/Lima");
  save();
  await settled();
  expect(server.sent).toEqual([]);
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
  /** Asks to change the currency and the phone; meanwhile a colleague saves `theirs`. */
  function askedWhile(theirs: Record<string, unknown>) {
    const { rerender } = render(<GeneralPage />);
    type("SetDetCurrency", "SAR");
    type("SetDetPhone", "07 000");
    save();
    const change = (more: Record<string, unknown>) => {
      server.settings = { ...server.settings, ...more };
      rerender(<GeneralPage />);
    };
    change(theirs);
    return change;
  }
  const closedQuestion = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  test.each([
    ["another changed field", { dealershipPhone: "06 999" }, "SetDetPhone", "06 999"],
    ["the currency", { currency: "AED" }, "SetDetCurrency", "UAE dirham"],
    ["the currency, to the one asked for", { currency: "SAR" }, "SetDetCurrency", "Saudi riyal"],
    ["the symbol alone", { currencySymbol: "JD" }, "SetDetCurrency", "Jordanian dinar (JD)"],
  ])("%s moved while the question was open: nothing goes out, and the field says so", async (_name, theirs, key, now) => {
    askedWhile(theirs);
    confirm();
    await closedQuestion();
    expect(server.sent).toEqual([]);
    expect(screen.getByRole("alert").textContent).toContain(now);
    expect([field("SetDetCurrency").value, field("SetDetPhone").value]).toEqual(["SAR", "07 000"]);
    await waitFor(() => expect(document.activeElement).toBe(field(key)));
  });
  test("the approval switched off, without a limit, while the question was open: nothing goes out", async () => {
    server.settings = { ...server.settings, approvalMinProfitPercent: undefined };
    const { rerender } = render(<GeneralPage />);
    type("SetDetLowest", "5");
    type("SetDetCurrency", "SAR");
    save();
    server.settings = { ...server.settings, approvalThresholdEnabled: false };
    rerender(<GeneralPage />);
    confirm();
    await closedQuestion();
    expect(server.sent).toEqual([]);
    await waitFor(() => expect(document.activeElement).toBe(field("SetDetLowest")));
  });
  test("a field nobody here touched moved: it still saves, without that field", async () => {
    askedWhile({ dealershipAddress: "New street" });
    confirm();
    await waitFor(() => expect(sent()).toEqual([{ currency: "SAR", currencySymbol: "ر.س", dealershipPhone: "07 000" }]));
    await closedQuestion();
  });
  test("a second try after a refusal looks again at what is stored", async () => {
    server.answer = async () => { throw new ConvexError("Not today."); };
    const change = askedWhile({});
    confirm();
    await dialog().findByRole("alert");
    expect(server.sent).toHaveLength(1);
    change({ dealershipPhone: "06 999" });
    confirm();
    await closedQuestion();
    expect(server.sent).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toContain("06 999");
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
