/**
 * The finance company's DEALER-side purchase LTV, which this form never asked for.
 *
 * `defaultLtvPercent` has a schema field and `finance.createCompany` has always
 * accepted it — the form simply omitted it, so every company created through the
 * product had none. Nothing caught it because the backend tests set the field
 * with `ctx.db.patch`, which is exactly the kind of fixture shortcut that hides
 * a missing screen.
 *
 * The consequence is not cosmetic. `resolveAppliedLtv` THROWS without it, so
 * `suggestQuotationForApplication` throws, and an uncaught throw from `useQuery`
 * during render took the entire deal cockpit down with a Convex stack trace —
 * found by rendering the real screen against a company created through this very
 * form.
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
    // The form reads the org currency; the shared `useQuery` mock answers `[]`, which resolves to JOD.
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

function write(label: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

/** `useMutation` is mocked by reference name, so the two are distinguishable. */
async function createWith(share?: string) {
  render(<AddCompanyDialog {...shared} />);
  write(/^FinCoName/, "National Finance");
  write(/^FinCoRate/, "0");
  write(/^FinCoTerm/, "72");
  write(/^FinCoGrace/, "0");
  fireEvent.click(screen.getByLabelText("FinCoWhoEveryone"));
  if (share) write(/^FinCoShare/, share);
  fireEvent.click(screen.getByRole("button", { name: "FinCoAdd" }));
  await waitFor(() => expect(mutations.create).toHaveBeenCalled());
  return mutations.create.mock.calls[0][0];
}

describe("the dealer-side purchase LTV", () => {
  test("is offered by the form and sent on create", async () => {
    expect(await createWith("90")).toMatchObject({ defaultLtvPercent: 90 });
  });

  test("cannot be silently cleared by emptying the field", async () => {
    const company = {
      _id: "company_1",
      name: "National Finance",
      profitRate: 0,
      maxTermMonths: 72,
      gracePeriodMonths: 0,
      defaultLtvPercent: 90,
      isActive: true,
    } as unknown as Company;
    render(<TermsDialog {...shared} company={company} />);

    write(/^FinCoShare/, "");
    fireEvent.click(screen.getByRole("button", { name: "FinCoTermsOk" }));

    // `updateCompany` treats an omitted dealer rule as "leave it alone", so a
    // blank submission closed the dialog on a success toast while the old rate
    // stayed in force — and every later deal was quoted against a rule the
    // operator believed they had removed.
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(mutations.update).not.toHaveBeenCalled();
    expect(screen.getByText("FinCoCannotClear")).toBeTruthy();
  });

  test("is omitted rather than sent as zero when left blank", async () => {
    // Zero is not "unset": `resolveAppliedLtv` refuses anything at or below it,
    // so a defaulted 0 would be an always-invalid rate stored on every company
    // whose rate nobody knows.
    expect((await createWith()).defaultLtvPercent).toBeUndefined();
  });
});
