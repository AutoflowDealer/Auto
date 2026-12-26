import {
  act,
  renderHook,
  render,
  screen,
  fireEvent,
} from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { Repayment } from "./Team";
import { usePayroll } from "./usePayroll";

const pay = vi.hoisted(() => vi.fn());
vi.mock("@/components/providers/OrgProvider", () => ({
  useOrg: () => ({ activeOrgId: "org" }),
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", t: (key: string) => key }),
}));
vi.mock("@/hooks/useCurrency", () => ({
  useCurrency: () => ({ code: "JOD" }),
}));
vi.mock("@/hooks/useCommandIdentity", () => ({
  useCommandIdentity: () => ({ for: () => "repayment", retire: vi.fn() }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: Parameters<typeof getFunctionName>[0]) => {
      switch (getFunctionName(ref)) {
        case "memberships:getMyMembership":
          return { permissions: ["manage:payroll"] };
        case "payroll:listPayrollBankOptions":
          return {
            banks: [
              { _id: "one", name: "First bank" },
              { _id: "two", name: "Other bank" },
            ],
          };
        case "payroll:listAdvances":
          return [
            {
              _id: "loan",
              date: Date.UTC(2026, 0, 1),
              userName: "Sam",
              currency: "JOD",
              outstanding: 300,
            },
          ];
        case "payroll:listRuns":
          return [{ _id: "run", status: "APPROVED", approvalRevision: 4 }];
        default:
          return [];
      }
    },
    usePaginatedQuery: () => ({ results: [] }),
    useMutation: () => pay,
  };
});

test("an interrupted payment retries only the original bank, method and approval", async () => {
  let fail!: (reason: Error) => void;
  pay
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    )
    .mockResolvedValue({ status: "PAID" });
  const { result } = renderHook(usePayroll);
  const run = "run" as Id<"payrollRuns">;
  act(() => result.current.setPayBankIds({ run: "one" }));
  let response!: Promise<void>;
  act(() => {
    response = result.current.payRunHandler(run, 4);
  });
  expect(result.current.payments[run]?.sending).toBe(true);
  act(() => {
    result.current.setPayBankIds({ run: "two" });
    result.current.setPayMethods({ run: "CASH" });
  });
  await act(async () => {
    await result.current.payRunHandler(run, 4);
  });
  expect(pay).toHaveBeenCalledOnce();
  await act(async () => {
    fail(new Error("network"));
    await response;
  });
  expect(result.current.payments[run]?.bankName).toBe("First bank");
  act(() => result.current.setPayMethods({ other: "CASH" }));
  await act(async () => {
    await result.current.payRunHandler("other" as Id<"payrollRuns">, 1);
  });
  expect(pay).toHaveBeenLastCalledWith(
    expect.objectContaining({ runId: "other", method: "CASH" }),
  );
  expect(result.current.payments[run]?.bankName).toBe("First bank");
  pay.mockClear();
  await act(async () => {
    await result.current.payRunHandler(run, 5);
  });
  expect(pay).not.toHaveBeenCalled();
  await act(async () => {
    await result.current.payRunHandler(run, 4);
  });
  expect(pay).toHaveBeenCalledOnce();
  expect(pay.mock.calls[0][0]).toEqual({
    orgId: "org",
    runId: run,
    approvalRevision: 4,
    bankAccountId: "one",
    method: "BANK_TRANSFER",
  });
  expect(result.current.payments[run]).toBeUndefined();
});

test("a repayment confirmed past UTC midnight keeps its reviewed accounting day", async () => {
  pay.mockReset().mockResolvedValue("receipt");
  const time = vi
    .spyOn(Date, "now")
    .mockReturnValue(Date.UTC(2026, 0, 31, 23, 59));
  function Form() {
    const p = usePayroll();
    const a = p.advances?.[0];
    return a ? <Repayment p={p} a={a} close={vi.fn()} /> : null;
  }
  try {
    render(<Form />);
    fireEvent.change(screen.getByRole("spinbutton"), {
      target: { value: "25" },
    });
    fireEvent.click(screen.getByRole("button", { name: "MarkRecovered" }));
    expect(screen.getByText(/31 Jan 2026/)).toBeTruthy();
    time.mockReturnValue(Date.UTC(2026, 1, 1, 0, 1));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "MarkRecovered" }));
    });
    expect(pay).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        advanceId: "loan",
        amount: 25,
        date: Date.UTC(2026, 0, 31),
      }),
    );
  } finally {
    time.mockRestore();
  }
});

test("full balance uses the original fils and blocks lossy repayment", () => {
  pay.mockReset();
  function Form() {
    const p = usePayroll();
    const a = p.advances?.[0];
    return a ? (
      <Repayment
        p={p}
        close={vi.fn()}
        a={{
          ...a,
          amountMinor: 9000000000000000,
          recoveredMinor: 978,
          outstanding: 8999999999999022 / 1000,
        }}
      />
    ) : null;
  }
  render(<Form />);
  fireEvent.click(screen.getByRole("button", { name: "PayFullDirect" }));
  expect((screen.getByRole("spinbutton") as HTMLInputElement).value).toBe(
    "8999999999999.022",
  );
  expect(screen.getByText("PayExactAmount")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "MarkRecovered" }));
  expect(pay).not.toHaveBeenCalled();
});
