/**
 * SCRUM-428: the finance company's first-payment offset rule, which this form
 * never asked for.
 *
 * `customerFirstPaymentOffsetsUnfinancedShare` has a schema field and both
 * company mutations have always accepted it, but no screen could set it. The
 * quotation solver refuses to guess it (OFFSET_RULE_UNKNOWN), so every company
 * created through the product left every quote uncalculated — which is what
 * held the Trusted Main E2E, and with it the production deploy, red.
 *
 * SCRUM-1207: asked of the form that replaced the old dialog.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mutations = vi.hoisted(() => ({
  create: vi.fn(async (args: Record<string, unknown>) => {
    void args;
    return "company_1";
  }),
  update: vi.fn(async (args: Record<string, unknown>) => {
    void args;
    return null;
  }),
}));

vi.mock("convex/react", () => ({
  useMutation: (reference: { name?: string } | string) =>
    String(reference).includes("update") ? mutations.update : mutations.create,
  useQuery: () => [],
}));

vi.mock("@/convex/_generated/api", () => ({
  api: {
    finance: { createCompany: "finance:createCompany", updateCompany: "finance:updateCompany" },
    orgSettings: { get: "orgSettings:get" },
  },
}));

vi.mock("@/components/providers/OrgProvider", () => ({
  useOrg: () => ({ activeOrgId: "org_1" }),
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, locale: "en", isRtl: false }),
}));

import type { Company } from "./finance/companyTerms";
import { AddCompanyDialog, TermsDialog } from "./finance/TermsDialog";

afterEach(() => {
  cleanup();
  mutations.create.mockClear();
  mutations.update.mockClear();
});

const shared = { orgId: "org_1" as never, companies: [], kinds: [], currency: "JOD", onClose: () => {} };

function existing(rule: boolean | undefined) {
  return {
    _id: "company_1",
    name: "National Finance",
    profitRate: 0,
    maxTermMonths: 72,
    gracePeriodMonths: 0,
    isActive: true,
    customerFirstPaymentOffsetsUnfinancedShare: rule,
  } as unknown as Company;
}

const terms = (rule: boolean | undefined) => <TermsDialog {...shared} company={existing(rule)} />;

function ruleSelect() {
  return screen.getByLabelText(/^FinCoOffsets/) as HTMLSelectElement;
}

function optionValues() {
  return Array.from(ruleSelect().options).map((option) => option.value);
}

function write(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function createWith(choice?: "yes" | "no") {
  render(<AddCompanyDialog {...shared} />);
  write(/^FinCoName/, "National Finance");
  write(/^FinCoRate/, "0");
  write(/^FinCoTerm/, "72");
  write(/^FinCoGrace/, "0");
  fireEvent.click(screen.getByLabelText("FinCoWhoEveryone"));
  if (choice) fireEvent.change(ruleSelect(), { target: { value: choice } });
  fireEvent.click(screen.getByRole("button", { name: "FinCoAdd" }));
  await waitFor(() => expect(mutations.create).toHaveBeenCalled());
  return mutations.create.mock.calls[0][0];
}

describe("the first-payment offset rule", () => {
  test("is offered by the form, by its label, and starts not confirmed on a new company", () => {
    render(<AddCompanyDialog {...shared} />);
    expect(ruleSelect().value).toBe("");
    expect(optionValues()).toEqual(["", "yes", "no"]);
  });

  test("is omitted, not sent as false, when left not confirmed", async () => {
    // false is a real answer (the rule does not apply); unset means nobody has
    // asked the company. Defaulting one into the other is the defect class.
    const args = await createWith();
    expect(args.customerFirstPaymentOffsetsUnfinancedShare).toBeUndefined();
  });

  test("sends true for Yes and false for No on create", async () => {
    expect((await createWith("yes")).customerFirstPaymentOffsetsUnfinancedShare).toBe(true);
    cleanup();
    mutations.create.mockClear();
    expect((await createWith("no")).customerFirstPaymentOffsetsUnfinancedShare).toBe(false);
  });

  test("shows a stored answer, and does not offer to unset it", () => {
    // updateCompany reads an omitted rule as "leave it alone", so offering
    // "Not confirmed" here would save as a success while the old rule stayed.
    render(terms(false));
    expect(ruleSelect().value).toBe("no");
    expect(optionValues()).toEqual(["yes", "no"]);
  });

  test("a rule saved elsewhere while the dialog is open never makes it display an answer it will not send", () => {
    const { rerender } = render(terms(undefined));
    // Same company, reactive prop update: the form keeps what it opened with.
    rerender(terms(true));
    expect(ruleSelect().value).toBe("");
    expect(optionValues()).toEqual(["", "yes", "no"]);
  });

  test("can be confirmed on an existing company that never had it", async () => {
    render(terms(undefined));
    expect(ruleSelect().value).toBe("");
    fireEvent.change(ruleSelect(), { target: { value: "yes" } });
    fireEvent.click(screen.getByRole("button", { name: "FinCoTermsOk" }));
    await waitFor(() => expect(mutations.update).toHaveBeenCalled());
    expect(mutations.update.mock.calls[0][0]).toMatchObject({
      id: "company_1",
      customerFirstPaymentOffsetsUnfinancedShare: true,
    });
  });

  test("an existing company left unconfirmed saves without the rule", async () => {
    render(terms(undefined));
    // Something has to change: an unchanged form sends nothing at all.
    write(/^FinCoName/, "National Finance Group");
    fireEvent.click(screen.getByRole("button", { name: "FinCoTermsOk" }));
    await waitFor(() => expect(mutations.update).toHaveBeenCalled());
    expect(mutations.update.mock.calls[0][0].customerFirstPaymentOffsetsUnfinancedShare).toBeUndefined();
  });
});
