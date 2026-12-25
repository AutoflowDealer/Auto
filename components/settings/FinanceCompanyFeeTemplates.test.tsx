/**
 * Verification of the retirement of company fee templates in favor of
 * company `adminFees` (Execution Fees / مصاريف التنفيذ) as the single
 * authoritative expected fee figure.
 *
 * Old business rule:
 * - Finance company dialog rendered a complex `fee-templates-section` where operators
 *   configured itemized fee templates (lien, insurance, evaluation, etc.).
 *
 * Why obsolete:
 * - Fee templates policy created duplicate, conflicting authorities for expected
 *   dealer-borne fees alongside company `adminFees` (Execution Fees).
 * - PR unified deal execution fees under `financeCompanies.adminFees`.
 *
 * New invariant:
 * - The company form does NOT render the duplicate `fee-templates-section`.
 * - The form configures `adminFees` ("Execution fee") as the single fee authority.
 * - Submissions carry `adminFees` and do not submit `feeTemplates`.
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
  useMutation: (reference: string) => (reference.includes("update") ? mutations.update : mutations.create),
  useQuery: () => ({ currency: "JOD" }),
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
const stored = (more: object) =>
  ({
    _id: "company_1",
    name: "National Finance",
    profitRate: 4.5,
    maxTermMonths: 72,
    gracePeriodMonths: 0,
    defaultLtvPercent: 90,
    isActive: true,
    ...more,
  }) as unknown as Company;

const renderEdit = (adminFees?: number) => render(<TermsDialog {...shared} company={stored({ adminFees })} />);
const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement;
const feeField = () => field(/^FinCoFee/);
const write = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });
const save = () => fireEvent.click(screen.getByRole("button", { name: "FinCoTermsOk" }));

describe("fee templates retirement in the finance company form", () => {
  test("does NOT render fee-templates-section or fee template controls", () => {
    renderEdit(700);
    expect(screen.queryByTestId("fee-templates-section")).toBeNull();
    expect(screen.queryByText("FeeTemplateType")).toBeNull();
  });

  test("renders the execution fee (adminFees) as the single configured fee field", () => {
    renderEdit(700);
    // `getBy` refuses two of them.
    expect(feeField().value).toBe("700");
  });

  test("keeps the revision from the opened form snapshot when the reactive company prop advances", async () => {
    const view = render(<TermsDialog {...shared} company={stored({ adminFees: 700, editRevision: 3 })} />);
    write(field(/^FinCoName/), "My stale local edit");

    // Simulate Convex pushing another editor's committed version while this
    // dialog remains open. The form intentionally stays untouched, therefore
    // its CAS token must stay untouched too.
    view.rerender(
      <TermsDialog {...shared} company={stored({ name: "Other editor's committed name", adminFees: 900, editRevision: 4 })} />
    );
    expect(field(/^FinCoName/).value).toBe("My stale local edit");
    save();

    await waitFor(() => expect(mutations.update).toHaveBeenCalled());
    const payload = mutations.update.mock.calls[0][0];
    expect(payload.expectedEditRevision).toBe(3);
    expect(payload.name).toBe("My stale local edit");
    expect(payload.adminFees).toBe(700);
  });

  test("saving edit sends adminFees and omits feeTemplates", async () => {
    renderEdit(700);
    write(feeField(), "750");
    save();

    await waitFor(() => expect(mutations.update).toHaveBeenCalled());
    const payload = mutations.update.mock.calls[0][0];
    expect(payload.adminFees).toBe(750);
    expect(payload.expectedEditRevision).toBe(1);
    expect(payload.feeTemplates).toBeUndefined();
  });

  test("saving edit with unset adminFees preserves adminFees as undefined", async () => {
    renderEdit(undefined);
    write(field(/^FinCoName/), "Updated Name");
    save();

    await waitFor(() => expect(mutations.update).toHaveBeenCalled());
    const payload = mutations.update.mock.calls[0][0];
    expect(payload.name).toBe("Updated Name");
    expect(payload.adminFees).toBeUndefined();
    expect(payload.feeTemplates).toBeUndefined();
  });

  test("saving edit with explicit 0 sends adminFees as 0", async () => {
    renderEdit(undefined);
    write(feeField(), "0");
    save();

    await waitFor(() => expect(mutations.update).toHaveBeenCalled());
    expect(mutations.update.mock.calls[0][0].adminFees).toBe(0);
  });

  test("saving new company sends adminFees and omits feeTemplates", async () => {
    render(<AddCompanyDialog {...shared} />);
    write(field(/^FinCoName/), "New Finance Co");
    write(field(/^FinCoRate/), "4.5");
    write(field(/^FinCoTerm/), "72");
    write(field(/^FinCoGrace/), "0");
    write(feeField(), "600");
    fireEvent.click(screen.getByLabelText("FinCoWhoEveryone"));
    fireEvent.click(screen.getByRole("button", { name: "FinCoAdd" }));

    await waitFor(() => expect(mutations.create).toHaveBeenCalled());
    const payload = mutations.create.mock.calls[0][0];
    expect(payload.name).toBe("New Finance Co");
    expect(payload.adminFees).toBe(600);
    expect(payload.feeTemplates).toBeUndefined();
  });

  test("clearing an existing adminFees value is refused on the form and does not submit", async () => {
    renderEdit(700);
    write(feeField(), "");
    save();

    expect((await screen.findByRole("alert")).textContent).toBe("FinCoCannotClear");
    expect(mutations.update).not.toHaveBeenCalled();
  });
});
