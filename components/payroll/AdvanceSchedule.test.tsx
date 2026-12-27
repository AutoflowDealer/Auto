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
  amountMinor: 300000,
  outstanding: 300,
  recoveredMinor: 0,
  planRevision: 2,
  installments: [],
  date: Date.UTC(2026, 11, 15),
};
const close = vi.fn();
function editor(revision = 2, saved: Partial<Advance> = {}) {
  const p = {
    t: translate,
    locale: state.locale,
    code: "JOD",
    activeOrgId: "org",
  } as unknown as Payroll;
  const advance = {
    ...source,
    planRevision: revision,
    ...saved,
  } as unknown as Advance;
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

test.each(["en", "ar"] as const)(
  "won't round the dealer's installment at confirmation (%s)",
  async (locale) => {
    state.locale = locale;
    render(editor());
    generate();
    const d = dictionaries[locale];
    const input = screen.getByLabelText(d.PayDueLabel + " 1");
    const save = () => screen.getByRole("button", { name: d.PaySave });
    fireEvent.change(input, { target: { value: "25.1234" } });
    fireEvent.click(save());
    expect(screen.queryByText(d.PayCheck)).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe(d.PayExactAmount);
    expect(state.save).not.toHaveBeenCalled();

    // Still within the safe integer range in fils, but rounded by major-unit formatting.
    fireEvent.change(input, { target: { value: "8999999999999.029" } });
    fireEvent.click(save());
    expect(screen.queryByText(d.PayCheck)).toBeNull();
    expect(state.save).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: "25.123" } });
    fireEvent.click(save());
    expect(screen.getByText(/25\.123/)).toBeTruthy();
    fireEvent.click(save());
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect(state.save.mock.calls[0][0].installments[0]).toEqual({
      date: Date.UTC(2027, 0, 31),
      amount: 25.123,
    });
  },
);

test("editing a saved installment reads its exact minor units", () => {
  const date = Date.UTC(2027, 0, 31);
  const amountMinor = 8999999999999022;
  render(
    editor(2, {
      installments: [{ date, amount: amountMinor / 1000 }],
      repaymentPlan: [{ date, amountMinor }],
    }),
  );
  const entry = screen.getByLabelText(dictionaries.en.PayDueLabel + " 1");
  expect((entry as HTMLInputElement).value).toBe("8999999999999.022");
  expect(screen.getByRole("alert").textContent).toBe(
    dictionaries.en.PayExactAmount,
  );
});
