import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { ReactNode } from "react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import PayrollPage from "@/app/(dashboard)/[orgId]/payroll/page";

const state = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  mode: "normal",
  payroll: {} as Record<string, unknown>,
}));
const translate = (key: string) =>
  (dictionaries[state.locale] as Record<string, string>)[key] ?? key;
vi.mock("@/components/auth/RoleGuard", () => ({
  RoleGuard: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@/components/providers/OrgProvider", () => ({
  useOrg: () => ({ activeOrgId: "org" }),
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: translate,
    locale: state.locale,
    isRtl: state.locale === "ar",
  }),
}));
vi.mock("@/components/payroll/usePayroll", () => ({
  usePayroll: () => state.payroll,
  METHODS: ["CASH", "BANK_TRANSFER", "CHEQUE", "CARD"],
}));
vi.mock("convex/react", () => ({
  useQuery: (_ref: unknown, args: { runId?: string }) => {
    if (state.mode === "error" && args?.runId)
      throw new Error("Synthetic loading error");
    return args?.runId ? state.payroll.runItems : { held: [] };
  },
  usePaginatedQuery: () => ({ results: [], status: "Exhausted" }),
  useMutation: () => vi.fn(),
}));
afterEach(cleanup);

// Only the contained visual test enables the fixture. All people and amounts are invented.
const dir = process.env.PAYROLL_PLAN_FIXTURE_DIR;
test.skipIf(!dir).each(["en", "ar"] as const)(
  "payroll layout fixtures %s",
  (locale) => {
    state.locale = locale;
    state.mode = "normal";
    const d = dictionaries[locale];
    const userName = locale === "ar" ? "سليم إبراهيم" : "Salim Ibrahim";
    const employee = { userName, userId: "staff" };
    const run = {
      _id: "run",
      periodYear: 2027,
      periodMonth: 1,
      currency: "JOD",
      status: "DRAFT",
      employeeCount: 1,
    };
    const advance = {
      ...employee,
      _id: "advance-013917",
      orgId: "org",
      date: Date.UTC(2026, 11, 21),
      currency: "JOD",
      amount: 300,
      amountMinor: 300000,
      recovered: 0,
      recoveredMinor: 0,
      outstanding: 300,
      eligibleEmployee: true,
      status: "OUTSTANDING",
      repaymentPlan: [
        { date: Date.UTC(2027, 0, 31), amountMinor: 50000 },
        { date: Date.UTC(2027, 2, 31), amountMinor: 100000 },
        { date: Date.UTC(2027, 3, 30), amountMinor: 150000 },
      ],
      installments: [
        { date: Date.UTC(2027, 0, 31), amount: 50 },
        { date: Date.UTC(2027, 2, 31), amount: 100 },
        { date: Date.UTC(2027, 3, 30), amount: 150 },
      ],
    };
    const values = {
      activeOrgId: "org",
      code: "JOD",
      locale,
      t: translate,
      bankIsOffered: () => false,
      canManage: true,
      compensation: [employee],
      members: [employee],
      salaryByUser: new Map([["staff", 600]]),
      runs: [run],
      advances: [advance],
      uncertainRun: null,
      uncertainRecoveries: new Set(),
      recoveringIds: new Set(),
      recoverAmounts: {},
      recoverMethods: {},
      recoverBankIds: {},
      recoverDates: {},
      payMethods: {},
      payBankIds: {},
      salaryDrafts: {},
      runItems: [
        {
          ...employee,
          _id: "slip",
          runId: "run",
          currency: "JOD",
          reviewKey: "review",
          reviewNet: 550,
          reviewGross: 600,
          netMinor: 550000,
          grossMinor: 600000,
          baseSalaryMinor: 600000,
          commissionMinor: 0,
          advanceDeductionMinor: 50000,
          advanceAllocations: [
            { ...advance.repaymentPlan[0], advanceId: advance._id },
          ],
          net: 550,
          gross: 600,
          baseSalary: 600,
          commission: 0,
          advanceDeduction: 50,
          deductions: [{ ...advance.installments[0], advanceId: advance._id }],
        },
      ],
    };
    state.payroll = values;
    function capture(name: string) {
      expect(document.body.textContent?.trim().length).toBeGreaterThan(2);
      writeFileSync(
        resolve(dir!, name + "-" + locale + ".html"),
        document.body.innerHTML,
      );
    }
    render(<PayrollPage />);
    capture("overview");
    fireEvent.mouseDown(screen.getByRole("tab", { name: d.PayAdvances }), {
      button: 0,
    });
    fireEvent.click(screen.getByRole("button", { name: d.PayDetails }));
    capture("advances");
    fireEvent.click(screen.getByRole("button", { name: d.PayEditPlan }));
    expect(screen.getByLabelText(d.PayStart)).toBeTruthy();
    capture("editor");
    cleanup();
    state.payroll = { ...values, openRun: "run" };
    render(<PayrollPage />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    capture("review");
    cleanup();
    state.payroll = { ...values, runs: undefined, advances: undefined };
    render(<PayrollPage />);
    capture("loading");
    cleanup();
    state.payroll = {
      ...values,
      runs: [],
      members: [],
      compensation: [],
      advances: [],
    };
    render(<PayrollPage />);
    capture("empty");
    cleanup();
    state.payroll = values;
    state.mode = "error";
    render(<PayrollPage />);
    expect(screen.getByText(d.PayError)).toBeTruthy();
    capture("error");
  },
);

test("another future installment does not prevent server reapproval of a changed plan", () => {
  state.locale = "en";
  state.mode = "normal";
  const payRunHandler = vi.fn().mockResolvedValue(undefined);
  const date = Date.UTC(2099, 11, 3);
  const unchanged = { advanceId: "first", amount: 30, date };
  const removed = { advanceId: "second", amount: 40, date };
  state.payroll = {
    t: translate,
    code: "JOD",
    activeOrgId: "org",
    locale: "en",
    canManage: true,
    members: [],
    compensation: [],
    payMethods: { run: "CASH" },
    payBankIds: {},
    payments: {},
    uncertainRun: null,
    openRun: "run",
    payRunHandler,
    runs: [
      {
        _id: "run",
        currency: "JOD",
        status: "APPROVED",
        periodYear: 2099,
        periodMonth: 12,
        approvalRevision: 4,
        totalGross: 600,
        totalNet: 530,
      },
    ],
    runItems: [
      {
        _id: "slip",
        runId: "run",
        userId: "staff",
        userName: "Sam",
        currency: "JOD",
        reviewGross: 600,
        reviewNet: 530,
        netMinor: 530000,
        grossMinor: 600000,
        baseSalaryMinor: 600000,
        commissionMinor: 0,
        advanceDeductionMinor: 70000,
        advanceAllocations: [unchanged, removed].map((row) => ({
          ...row,
          amountMinor: row.amount * 1000,
        })),
        net: 530,
        gross: 600,
        baseSalary: 600,
        commission: 0,
        advanceDeduction: 70,
        deductions: [unchanged, removed],
      },
    ],
    advances: undefined,
  };
  render(<PayrollPage />);
  expect(screen.getByText(dictionaries.en.PayEarly)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Record payment/ }));
  expect(screen.getByText("second")).toBeTruthy();
  expect(payRunHandler).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: dictionaries.en.PayRecord }),
  );
  expect(payRunHandler).toHaveBeenCalledWith("run", 4);
});

test.each([
  ["DRAFT", true],
  ["APPROVED", true],
  ["DRAFT", false],
] as const)(
  "failed details only allow a manager to cancel a draft (%s, manage=%s)",
  async (status, canManage) => {
    state.mode = "error";
    state.locale = "en";
    const cancel = vi.fn().mockResolvedValue(true);
    state.payroll = {
      t: translate,
      canManage,
      activeOrgId: "org",
      code: "JOD",
      locale: "en",
      runs: [
        {
          _id: "run",
          periodYear: 2026,
          periodMonth: 12,
          status,
          currency: "JOD",
        },
      ],
      openRun: "run",
      members: [],
      compensation: [],
      advances: [],
      cancel,
      setOpenRun: vi.fn(),
    };
    render(<PayrollPage />);
    const button = () =>
      screen.queryByRole("button", { name: dictionaries.en.PayCancel });
    expect(screen.getByRole("dialog").textContent).toContain(
      dictionaries.en.PayError,
    );
    if (canManage && status === "DRAFT") {
      fireEvent.click(button()!);
      expect(cancel).not.toHaveBeenCalled();
      fireEvent.click(button()!);
      expect(cancel).toHaveBeenCalledWith("run");
    } else expect(button()).toBeNull();
  },
);

test.each(["DRAFT", "APPROVED"])(
  "shows exact net at %s confirmation",
  (status) => {
    state.locale = "en";
    state.mode = "normal";
    const grossMinor = 9000000000000000;
    const netMinor = grossMinor - 971;
    state.payroll = {
      t: translate,
      code: "JOD",
      activeOrgId: "org",
      locale: "en",
      canManage: true,
      members: [],
      compensation: [],
      payMethods: { run: "CASH" },
      payBankIds: {},
      uncertainRun: null,
      openRun: "run",
      payrollBanks: { banks: [] },
      runs: [
        {
          _id: "run",
          currency: "JOD",
          status,
          periodYear: 2026,
          periodMonth: 1,
          approvalRevision: 4,
          totalNetMinor: 0,
          totalGrossMinor: 0,
        },
      ],
      runItems: [
        {
          _id: "slip",
          runId: "run",
          userId: "staff",
          userName: "Sam",
          currency: "JOD",
          reviewKey: "review",
          reviewNet: netMinor / 1000,
          reviewGross: grossMinor / 1000,
          netMinor,
          grossMinor,
          baseSalaryMinor: grossMinor,
          commissionMinor: 0,
          net: netMinor / 1000,
          advanceDeductionMinor: 971,
          advanceAllocations: [
            { date: Date.UTC(2026, 0, 1), amountMinor: 971, advanceId: "one" },
          ],
        },
      ],
    };
    render(<PayrollPage />);
    const action =
      status === "DRAFT"
        ? dictionaries.en.PayApproveRun
        : dictionaries.en.PayRecord;
    fireEvent.click(screen.getByRole("button", { name: new RegExp(action) }));
    const confirmation = screen
      .getByText(dictionaries.en.PayCheck)
      .closest('[role="dialog"]');
    expect(confirmation?.textContent).toContain("8,999,999,999,999.029");
    expect(confirmation?.textContent).not.toContain("8,999,999,999,999.030");
  },
);
