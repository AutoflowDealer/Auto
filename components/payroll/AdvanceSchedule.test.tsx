import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { AdvanceSchedule } from "./AdvanceSchedule";
import type { Advance, Payroll } from "./usePayroll";

const state = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  save: vi.fn(),
}));
vi.mock("convex/react", () => ({ useMutation: () => state.save }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn() } }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: state.locale, t: translate }),
}));
function translate(key: string) {
  return (dictionaries[state.locale] as Record<string, string>)[key] ?? key;
}
const source = {
  _id: "advance-one",
  orgId: "org",
  status: "OUTSTANDING",
  eligibleEmployee: true,
  userName: "Sam",
  currency: "JOD",
  amount: 300,
  outstanding: 300,
  recoveredMinor: 0,
  planRevision: 2,
  installments: [],
  date: Date.UTC(2026, 11, 15),
};
const close = vi.fn();
function editor(revision = 2) {
  const p = {
    t: translate,
    locale: state.locale,
    code: "JOD",
    activeOrgId: "org",
  } as unknown as Payroll;
  const advance = { ...source, planRevision: revision } as unknown as Advance;
  return <AdvanceSchedule p={p} advance={advance} close={close} />;
}
beforeEach(() => {
  vi.clearAllMocks();
  state.locale = "en";
});
function generate() {
  const d = dictionaries[state.locale];
  const change = (el: HTMLElement, value: string) =>
    fireEvent.change(el, { target: { value } });
  change(screen.getByLabelText(d.PayStart), "2027-01-31");
  change(screen.getByLabelText(d.PayMonthly + " · JOD"), "50");
  change(screen.getByLabelText(d.PayMonths), "4");
  fireEvent.click(screen.getByRole("button", { name: d.PayFill }));
  fireEvent.click(screen.getByRole("button", { name: d.PaySkip + " 2" }));
  change(screen.getByLabelText(d.PayDueLabel + " 2"), "100");
  change(screen.getByLabelText(d.PayDueLabel + " 3"), "150");
}
test.each(["en", "ar"] as const)(
  "only confirms the dealer's three dates and amounts (%s)",
  async (locale) => {
    state.locale = locale;
    render(editor());
    generate();
    const confirm = () =>
      screen.getByRole("button", { name: dictionaries[locale].PaySave });
    fireEvent.click(confirm());
    expect(state.save).not.toHaveBeenCalled();
    fireEvent.click(confirm());
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(state.save).toHaveBeenCalledExactlyOnceWith({
      orgId: "org",
      advanceId: "advance-one",
      expectedRevision: 2,
      expectedRecoveredMinor: 0,
      installments: [
        { date: Date.UTC(2027, 0, 31), amount: 50 },
        { date: Date.UTC(2027, 2, 31), amount: 100 },
        { date: Date.UTC(2027, 3, 30), amount: 150 },
      ],
    });
  },
);
test("a live edit blocks confirmation of an old schedule", () => {
  const view = render(editor());
  generate();
  view.rerender(editor(3));
  expect(screen.getByRole("alert").textContent).toBe(
    dictionaries.en.PayChanged,
  );
  fireEvent.click(
    screen.getByRole("button", { name: dictionaries.en.PaySave }),
  );
  expect(screen.queryByText(dictionaries.en.PayCheck)).toBeNull();
  expect(state.save).not.toHaveBeenCalled();
});
