/**
 * SCRUM-1207: the finance companies page. Real page, dialogs and English words; only the server is
 * replaced. What is protected here is what reaches the server: a term nobody answered must never
 * become 0, 100 or "no". What changes under an open dialog is in FinanceCompaniesLive.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import FinancePage from "@/app/(dashboard)/[orgId]/settings/finance/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: never) => {
      const rows = server.rows[getFunctionName(ref)];
      if (rows instanceof Error) throw rows;
      return rows;
    },
    // Hands a failure back as a value, as the real one does.
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, server.rows[getFunctionName(query)]])),
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/finance" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
  }),
}));

const words = dictionaries.en;
const required = { name: "Bandar", profitRate: 4.625, maxTermMonths: 72, gracePeriodMonths: 2, isActive: true };
const complete = {
  ...required, adminFees: 350.125, defaultLtvPercent: 87.55, maxFinancingLTV: 95, insuranceRate: 0.333, commission: 12.5,
  includesCommissionInDebt: false, customerFirstPaymentOffsetsUnfinancedShare: false,
};
const company = (terms: object, id = "c1", more: object = {}) => ({
  _id: id, orgId: "org-a", acceptedStatuses: ["army"], editRevision: 3, ...terms, ...more,
});
const kind = (id: string, label: string, isActive = true) => ({ _id: id, label, isActive, order: 0 });
const inUpdate = { id: "c1", orgId: "org-a", expectedEditRevision: 3 };

beforeEach(() => {
  server.sent = [];
  server.answer = async () => null;
  server.rows = {
    "finance:listCompanies": [company(complete)],
    "orgCustomerStatuses:list": [kind("army", "Army"), kind("taxi", "Taxi"), kind("old", "Retired", false)],
    "documents:listRules": [{ _id: "p1", documentName: "ID card", isRequired: true }],
    "orgSettings:get": { currency: "JOD" },
  };
});
afterEach(cleanup);

const companies = (...rows: object[]) => { server.rows["finance:listCompanies"] = rows; };
const row = (name: string) => {
  const found = screen.getAllByRole("listitem").find((item) => item.querySelector("summary bdi")?.textContent === name);
  if (!found) throw new Error(`no row called ${name}`);
  fireEvent.click(found.querySelector("summary")!);
  return within(found);
};
const dialog = () => within(screen.getByRole("dialog"));
const press = (where: { getByRole: typeof screen.getByRole }, name: string) => fireEvent.click(where.getByRole("button", { name }));
/** A field by the start of its label: what follows is the unit, or "(optional)". */
const field = (label: string) => {
  const start = label.replace("{currency}", "JOD").toLowerCase();
  return dialog().getByLabelText<HTMLInputElement>((text) => text.toLowerCase().startsWith(start));
};
const write = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const openTerms = (name = "Bandar") => press(row(name), words.FinCoTerms);
const saveTerms = () => press(dialog(), words.FinCoTermsOk);
const isClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("the terms", () => {
  test("a term nobody answered is not sent when something else changes", async () => {
    companies(company(required));
    render(<FinancePage />);
    openTerms();
    write(words.FinCoName, "Bandar Finance");
    saveTerms();
    await isClosed();
    expect(server.sent).toEqual([["finance:updateCompany", { ...inUpdate, ...required, name: "Bandar Finance" }]]);
  });

  test("changing only the name sends the stored terms as they are, to the last decimal", async () => {
    companies(company({ ...complete, profitRate: 4.123456789, insuranceRate: 1 / 3 }));
    render(<FinancePage />);
    openTerms();
    write(words.FinCoName, "  Bandar Finance ");
    saveTerms();
    await isClosed();
    expect(server.sent).toEqual([
      ["finance:updateCompany", { ...inUpdate, ...complete, profitRate: 4.123456789, insuranceRate: 1 / 3, name: "Bandar Finance" }],
    ]);
  });

  test("spaces around what was there are not a change", async () => {
    companies(company({ ...complete, name: " Bandar " }));
    render(<FinancePage />);
    press(within(screen.getAllByRole("listitem")[0]), words.FinCoTerms);
    write(words.FinCoName, "Bandar  ");
    write(words.FinCoRate, " 4.625 ");
    saveTerms();
    await isClosed();
    expect(server.sent).toEqual([]);
  });

  test.each([
    ["0", { adminFees: 0 }],
    ["", {}],
    ["٢٥٠٫٥", { adminFees: 250.5 }],
  ])("a fee written as '%s' on a company without one", async (typed, sent) => {
    companies(company(required));
    render(<FinancePage />);
    openTerms();
    write(words.FinCoFee, typed);
    write(words.FinCoRate, "5");
    saveTerms();
    await isClosed();
    expect(server.sent).toEqual([["finance:updateCompany", { ...inUpdate, ...required, profitRate: 5, ...sent }]]);
  });

  test.each([
    [words.FinCoFee, "", words.FinCoCannotClear],
    [words.FinCoShare, " ", words.FinCoCannotClear],
    [words.FinCoShare, "0", words.FinCoShareRange],
    [words.FinCoShare, "96", words.FinCoShareAboveMost],
    [words.FinCoFee, "1,250", words.FinCoNotANumber],
    [words.FinCoFee, "1.0005", words.FinCoTooPrecise],
    [words.FinCoRate, "", words.FinCoNeedNumber],
    [words.FinCoTerm, "12.5", words.FinCoWholeMonths],
    [words.FinCoGrace, "72", words.FinCoGraceTooLong],
    [words.FinCoName, " ", words.SetListNeedName],
    [words.FinCoName, "north ", words.SetListTakenName],
  ])("%s cannot become '%s'", async (label, typed, reason) => {
    companies(company(complete), company({ ...complete, name: "North" }, "c2"));
    render(<FinancePage />);
    openTerms();
    write(label, typed);
    saveTerms();
    expect((await dialog().findByRole("alert")).textContent).toBe(reason);
    expect(field(label).value).toBe(typed);
    await waitFor(() => expect(document.activeElement).toBe(field(label)));
    expect(server.sent).toEqual([]);
  });

  test("a stored yes-or-no is shown and cannot be taken back; an unanswered one starts unanswered", () => {
    companies(company(complete), company({ ...required, name: "North" }, "c2"));
    render(<FinancePage />);
    const options = () => [...dialog().getByLabelText<HTMLSelectElement>(/first payment count/).options].map((one) => one.value);
    openTerms();
    expect(options()).toEqual(["yes", "no"]);
    expect(field(words.FinCoOffsets).value).toBe("no");
    press(dialog(), words.WorkBack);
    openTerms("North");
    expect(options()).toEqual(["", "yes", "no"]);
    expect(field(words.FinCoOffsets).value).toBe("");
  });

  test("a new company sends what was written and leaves out the rest", async () => {
    render(<FinancePage />);
    press(screen, words.FinCoAdd);
    press(dialog(), words.FinCoAdd);
    for (const reason of [words.SetListNeedName, words.FinCoNeedWho]) expect(await dialog().findByText(reason)).toBeTruthy();
    await dialog().findByRole("button", { name: words.FinCoAdd });
    expect(server.sent).toEqual([]);

    write(words.FinCoName, " North ");
    write(words.FinCoRate, "4.5");
    write(words.FinCoTerm, "84");
    write(words.FinCoGrace, "0");
    fireEvent.click(dialog().getByLabelText(words.FinCoWhoEveryone));
    press(dialog(), words.FinCoAdd);
    await isClosed();
    expect(server.sent).toEqual([
      ["finance:createCompany", {
        orgId: "org-a", name: "North", profitRate: 4.5, maxTermMonths: 84, gracePeriodMonths: 0, isActive: true, acceptedStatuses: [],
      }],
    ]);
  });

  test("a chosen kind that is no longer shown is said, taken out, and only the next press saves", async () => {
    companies(company(complete, "c1", { acceptedStatuses: ["army", "deleted-long-ago"] }));
    render(<FinancePage />);
    openTerms();
    expect(dialog().queryByLabelText("Retired")).toBeNull();
    fireEvent.click(dialog().getByLabelText("Taxi"));
    saveTerms();
    expect((await dialog().findByRole("alert")).textContent).toBe(words.FinCoKindGone);
    expect(server.sent).toEqual([]);
    await dialog().findByRole("button", { name: words.FinCoTermsOk });
    saveTerms();
    await isClosed();
    expect(server.sent[0][1].acceptedStatuses).toEqual(["army", "taxi"]);
  });

  test("with none left shown, the next press asks for one", async () => {
    companies(company(complete, "c1", { acceptedStatuses: ["army", "deleted-long-ago"] }));
    render(<FinancePage />);
    openTerms();
    fireEvent.click(dialog().getByLabelText("Army"));
    for (const reason of [words.FinCoKindGone, words.FinCoNeedKind]) {
      saveTerms();
      expect(await dialog().findByText(reason)).toBeTruthy();
      await dialog().findByRole("button", { name: words.FinCoTermsOk });
    }
    expect(server.sent).toEqual([]);
  });

  test("whoever changes another term is not asked about it, and who it accepts is not sent", async () => {
    companies(company(complete, "c1", { acceptedStatuses: ["army", "deleted-long-ago"] }));
    render(<FinancePage />);
    openTerms();
    write(words.FinCoRate, "5");
    saveTerms();
    await isClosed();
    expect(server.sent).toEqual([["finance:updateCompany", { ...inUpdate, ...complete, profitRate: 5 }]]);
  });

  test("a kind hidden while a new company is written is said before anything is sent", async () => {
    const page = render(<FinancePage />);
    press(screen, words.FinCoAdd);
    write(words.FinCoName, "North");
    write(words.FinCoRate, "4.5");
    write(words.FinCoTerm, "84");
    write(words.FinCoGrace, "0");
    fireEvent.click(dialog().getByLabelText(words.FinCoWhoSome));
    fireEvent.click(dialog().getByLabelText("Army"));
    fireEvent.click(dialog().getByLabelText("Taxi"));
    server.rows["orgCustomerStatuses:list"] = [kind("army", "Army", false), kind("taxi", "Taxi")];
    page.rerender(<FinancePage />);
    press(dialog(), words.FinCoAdd);
    expect((await dialog().findByRole("alert")).textContent).toBe(words.FinCoKindGone);
    expect(server.sent).toEqual([]);
    await dialog().findByRole("button", { name: words.FinCoAdd });
    press(dialog(), words.FinCoAdd);
    await isClosed();
    expect(server.sent.map(([name, sent]) => [name, sent.acceptedStatuses])).toEqual([["finance:createCompany", ["taxi"]]]);
  });
});

describe("the fee, stopping and bringing back", () => {
  test("the missing fee is asked for on top, and 'no fee' is saved as 0 beside the stored terms", async () => {
    companies(company(complete, "c2", { name: "North" }), company(required));
    render(<FinancePage />);
    const panel = within(screen.getByRole("region", { name: /Bandar/ }));
    press(panel, words.FinCoFillFee);
    press(dialog(), words.FinCoFeeOk);
    expect((await dialog().findByRole("alert")).textContent).toBe(words.FinCoNeedAnswer);
    fireEvent.click(dialog().getByLabelText(words.FinCoFeeYes));
    press(dialog(), words.FinCoFeeOk);
    expect((await dialog().findByRole("alert")).textContent).toBe(words.FinCoNeedNumber);
    expect(server.sent).toEqual([]);

    fireEvent.click(dialog().getByLabelText(words.FinCoFeeNo));
    press(dialog(), words.FinCoFeeOk);
    await isClosed();
    expect(server.sent).toEqual([["finance:updateCompany", { ...inUpdate, ...required, adminFees: 0 }]]);
  });

  test("stopping asks first and names the company", async () => {
    render(<FinancePage />);
    press(row("Bandar"), words.FinCoStop);
    expect(server.sent).toEqual([]);
    expect(dialog().getByText("Bandar")).toBeTruthy();
    press(dialog(), words.FinCoStop);
    await isClosed();
    expect(server.sent).toEqual([["finance:deleteCompany", { id: "c1", orgId: "org-a" }]]);
  });

  test.each([[[]], [["deleted-long-ago"]]])("a stopped company accepting %j comes back only once somebody says who it accepts", async (acceptedStatuses) => {
    companies(company(required, "c1", { isActive: false, acceptedStatuses }));
    render(<FinancePage />);
    press(row("Bandar"), words.FinCoBringBack);
    press(dialog(), words.FinCoBringBack);
    await dialog().findByRole("alert");
    expect(server.sent).toEqual([]);

    fireEvent.click(dialog().getByLabelText(words.FinCoWhoSome));
    fireEvent.click(dialog().getByLabelText("Taxi"));
    press(dialog(), words.FinCoBringBack);
    await isClosed();
    expect(server.sent).toEqual([["finance:updateCompany", { ...inUpdate, ...required, acceptedStatuses: ["taxi"] }]]);
  });

  test("a stopped company accepting a kind no longer shown comes back only on the next press, with the kinds shown", async () => {
    companies(company(required, "c1", { isActive: false, acceptedStatuses: ["army", "deleted-long-ago"] }));
    render(<FinancePage />);
    press(row("Bandar"), words.FinCoBringBack);
    press(dialog(), words.FinCoBringBack);
    expect((await dialog().findByRole("alert")).textContent).toBe(words.FinCoKindGone);
    expect(server.sent).toEqual([]);
    await dialog().findByRole("button", { name: words.FinCoBringBack });
    press(dialog(), words.FinCoBringBack);
    await isClosed();
    expect(server.sent).toEqual([["finance:updateCompany", { ...inUpdate, ...required, acceptedStatuses: ["army"] }]]);
  });
});

describe("the rest of the page", () => {
  test("a refused removal of a paper says why, and nothing is sent twice", async () => {
    let refuse = () => {};
    server.answer = () => new Promise((_, reject) => { refuse = () => reject(new ConvexError("Rule not found.")); });
    render(<FinancePage />);
    press(row("ID card"), words.FinCoPaperRemove);
    expect(server.sent).toEqual([]);
    press(dialog(), words.FinCoPaperRemove);
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(server.sent).toEqual([["documents:removeRule", { orgId: "org-a", ruleId: "p1" }]]);
    refuse();
    expect((await dialog().findByRole("alert")).textContent).toContain("Rule not found.");
  });

  test("a paper is added trimmed, for one company, and not twice for the same one", async () => {
    render(<FinancePage />);
    press(screen, words.FinCoPaperAdd);
    write(words.FinCoPaperName, "id CARD ");
    fireEvent.click(dialog().getByLabelText(words.FinCoPaperIfAny));
    press(dialog(), words.FinCoPaperAdd);
    expect((await dialog().findByRole("alert")).textContent).toBe(words.FinCoPaperTaken);
    fireEvent.change(field(words.FinCoPaperWhose), { target: { value: "c1" } });
    press(dialog(), words.FinCoPaperAdd);
    await isClosed();
    expect(server.sent).toEqual([["documents:addRule", { orgId: "org-a", companyId: "c1", documentName: "id CARD", isRequired: false }]]);
  });

  test.each([
    ["load", undefined, words.FinCoKindsLoading],
    ["fail", new Error("down"), words.KindFailed],
  ])("while the kinds of work %s, the companies stay, nothing is called ready and no figure is given", (_, kinds, reason) => {
    companies(company({ ...complete, maxTermMonths: 84 }));
    server.rows["orgCustomerStatuses:list"] = kinds;
    render(<FinancePage />);
    expect(row("Bandar").getAllByText(reason).length).toBeGreaterThan(0);
    expect(within(screen.getByRole("table")).getAllByRole("cell").map((cell) => cell.textContent)).toEqual([reason]);
    expect(screen.queryByText(words.FinCoStatus_ready)).toBeNull();
    expect(screen.queryByText(words.FinCoAllReady)).toBeNull();
  });

  test("the papers failing leaves the companies", () => {
    server.rows["documents:listRules"] = new Error("down");
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<FinancePage />);
    expect(row("Bandar")).toBeTruthy();
    expect(screen.getByText(words.FinCoPapersFailed)).toBeTruthy();
    quiet.mockRestore();
  });
});
