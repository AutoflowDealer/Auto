/**
 * SCRUM-1207: what is not known yet, or changes, while the finance companies page is open. An amount
 * must never be saved in another currency than the one it was written in, and nothing may land on a
 * company somebody else changed meanwhile. Real page and dialogs; only the server is replaced.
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
  said: [] as string[],
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: never) => server.rows[getFunctionName(ref)],
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, server.rows[getFunctionName(query)]])),
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/finance" }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: (words: string) => server.said.push(words), error: () => {} } }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
  }),
}));

const words = dictionaries.en;
const required = { name: "Bandar", profitRate: 4.5, maxTermMonths: 84, gracePeriodMonths: 0, isActive: true };
const complete = { ...required, adminFees: 350, defaultLtvPercent: 90, customerFirstPaymentOffsetsUnfinancedShare: false };
const company = (terms: object, more: object = {}) => ({ _id: "c1", orgId: "org-a", acceptedStatuses: ["army"], editRevision: 3, ...terms, ...more });
const inUpdate = { id: "c1", orgId: "org-a", expectedEditRevision: 3 };
const companies = (...rows: object[]) => { server.rows["finance:listCompanies"] = rows; };
const currency = (code: string) => { server.rows["orgSettings:get"] = { currency: code }; };

beforeEach(() => {
  server.sent = [];
  server.said = [];
  server.answer = async () => null;
  server.rows = {
    "orgCustomerStatuses:list": [{ _id: "army", label: "Army", isActive: true, order: 0 }],
    "documents:listRules": [],
  };
  companies(company(complete));
  currency("JOD");
});
afterEach(cleanup);

const dialog = () => within(screen.getByRole("dialog"));
const press = (where: { getByRole: typeof screen.getByRole }, name: string) => fireEvent.click(where.getByRole("button", { name }));
/** Presses a button of the only company's row. */
const pressInRow = (name: string) => {
  const row = screen.getAllByRole("listitem")[0];
  fireEvent.click(row.querySelector("summary")!);
  press(within(row), name);
};
const field = (label: string) => {
  const start = label.split("{")[0].toLowerCase();
  return dialog().getByLabelText<HTMLInputElement>((text) => text.toLowerCase().startsWith(start));
};
const write = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const openTerms = () => pressInRow(words.FinCoTerms);
const saveTerms = () => press(dialog(), words.FinCoTermsOk);
const isClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

describe("the dealership's currency", () => {
  test.each([
    ["with companies", [company(complete)]],
    ["without any", []],
  ])("until it is known, %s, no amount is shown and no dialog that takes one opens", (_, rows) => {
    companies(...rows);
    server.rows["orgSettings:get"] = undefined;
    const page = render(<FinancePage />);
    expect(document.body.textContent).not.toContain("JOD");
    for (const name of [words.FinCoAdd, words.FinCoTerms, words.FinCoFillFee]) expect(screen.queryByRole("button", { name })).toBeNull();

    currency("USD");
    page.rerender(<FinancePage />);
    press(screen, words.FinCoAdd);
    expect(field(words.FinCoFee).labels?.[0].textContent).toContain("USD");
  });

  const DIALOGS: [string, string, object, () => void][] = [
    ["adding", words.FinCoAdd, complete, () => {
      press(screen, words.FinCoAdd);
      for (const [label, value] of [[words.FinCoName, "North"], [words.FinCoRate, "4"], [words.FinCoTerm, "60"], [words.FinCoGrace, "0"]]) write(label, value);
      fireEvent.click(dialog().getByLabelText(words.FinCoWhoEveryone));
    }],
    ["the terms", words.FinCoTermsOk, complete, openTerms],
    ["the fee", words.FinCoFeeOk, required, () => {
      pressInRow(words.FinCoFillFee);
      fireEvent.click(dialog().getByLabelText(words.FinCoFeeYes));
    }],
  ];
  test.each(DIALOGS)("%s: when it changes under the open dialog, nothing is sent and what was typed stays", async (_, ok, terms, open) => {
    companies(company(terms));
    const page = render(<FinancePage />);
    open();
    write(words.FinCoFee, "425");
    currency("USD");
    page.rerender(<FinancePage />);
    press(dialog(), ok);
    await dialog().findByRole("button", { name: ok });
    expect(server.sent).toEqual([]);
    expect(dialog().getByRole("alert").textContent).toContain("USD");
    expect(field(words.FinCoFee).value).toBe("425");
    expect(field(words.FinCoFee).labels?.[0].textContent).toContain("JOD");
  });
});

describe("two people at once", () => {
  const change = (more: object = {}) =>
    companies(company({ ...complete, name: "Bandar Group", adminFees: 900 }, { editRevision: 4, ...more }));

  test("the revision is the one the form opened with; a refusal keeps what was typed and can load the latest", async () => {
    const page = render(<FinancePage />);
    openTerms();
    write(words.FinCoFee, "400");
    change();
    page.rerender(<FinancePage />);
    server.answer = async () => { throw new ConvexError("Changed since you opened them."); };
    saveTerms();
    expect((await dialog().findByRole("alert")).textContent).toContain("Changed since you opened them.");
    expect(server.sent[0][1]).toEqual({ ...inUpdate, ...complete, adminFees: 400 });
    expect(field(words.FinCoFee).value).toBe("400");

    press(dialog(), words.FinCoTakeLatest);
    expect(dialog().queryByRole("alert")).toBeNull();
    expect(field(words.FinCoFee).value).toBe("900");
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    write(words.FinCoFee, "400");
    server.answer = async () => null;
    saveTerms();
    await isClosed();
    expect(server.sent[1][1]).toEqual({ ...inUpdate, ...complete, name: "Bandar Group", adminFees: 400, expectedEditRevision: 4 });
  });

  test("another refusal does not claim that somebody changed the company", async () => {
    server.answer = async () => { throw new ConvexError("Not allowed here."); };
    render(<FinancePage />);
    openTerms();
    write(words.FinCoFee, "400");
    saveTerms();
    await dialog().findByRole("alert");
    expect(dialog().queryByText(new RegExp(words.FinCoChangedElsewhere))).toBeNull();
  });

  test("a second press while saving sends nothing", async () => {
    let done = (_: unknown) => {};
    server.answer = () => new Promise((resolve) => { done = resolve; });
    render(<FinancePage />);
    openTerms();
    write(words.FinCoFee, "400");
    saveTerms();
    fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
    expect(server.sent).toHaveLength(1);
    done(null);
    await isClosed();
  });

  test("stopping a company that changed sends nothing, shows how it is now, and only then can stop it", async () => {
    const page = render(<FinancePage />);
    pressInRow(words.FinCoStop);
    change();
    page.rerender(<FinancePage />);
    press(dialog(), words.FinCoStop);
    expect((await dialog().findByRole("alert")).textContent).toBe(words.FinCoChangedElsewhere);
    expect(server.sent).toEqual([]);
    expect(dialog().getByText("Bandar Group")).toBeTruthy();
    expect(dialog().getByText("900 JOD")).toBeTruthy();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);

    await dialog().findByRole("button", { name: words.FinCoStop });
    press(dialog(), words.FinCoStop);
    await isClosed();
    expect(server.sent).toEqual([["finance:deleteCompany", { id: "c1", orgId: "org-a" }]]);
  });

  test("a company somebody else stopped meanwhile is not stopped a second time", async () => {
    const page = render(<FinancePage />);
    pressInRow(words.FinCoStop);
    change({ isActive: false });
    page.rerender(<FinancePage />);
    press(dialog(), words.FinCoStop);
    await dialog().findByRole("alert");
    press(dialog(), words.FinCoStopSeen);
    await isClosed();
    expect(server.sent).toEqual([]);
  });
});

test.each([
  ["without its fee", required, words.FinCoBackNoFee],
  ["with its fee", complete, words.FinCoBack],
])("a company brought back %s is said to be back, and a missing fee is said too", async (_, terms, sentence) => {
  companies(company(terms, { isActive: false }));
  render(<FinancePage />);
  pressInRow(words.FinCoBringBack);
  press(dialog(), words.FinCoBringBack);
  await isClosed();
  expect(server.said.map((one) => one.replace(/[\u2068\u2069]/g, ""))).toEqual([sentence.replace("{name}", "Bandar")]);
});
