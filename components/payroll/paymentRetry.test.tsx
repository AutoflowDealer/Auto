import { act, renderHook } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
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
  useCommandIdentity: () => ({ for: vi.fn(), retire: vi.fn() }),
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
    .mockResolvedValueOnce({ status: "PAID" });
  const { result } = renderHook(usePayroll);
  const run = "run" as Id<"payrollRuns">;
  act(() => result.current.setPayBankIds({ run: "one" }));
  let response!: Promise<void>;
  act(() => {
    response = result.current.payRunHandler(run, 4);
  });
  expect(result.current.payment?.sending).toBe(true);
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
  expect(result.current.uncertainRunBankName).toBe("First bank");
  await act(async () => {
    await result.current.payRunHandler(run, 5);
  });
  expect(pay).toHaveBeenCalledOnce();
  await act(async () => {
    await result.current.payRunHandler(run, 4);
  });
  expect(pay).toHaveBeenCalledTimes(2);
  expect(pay.mock.calls[1]).toEqual(pay.mock.calls[0]);
  expect(pay.mock.calls[1][0]).toEqual({
    orgId: "org",
    runId: run,
    approvalRevision: 4,
    bankAccountId: "one",
    method: "BANK_TRANSFER",
  });
  expect(result.current.payment).toBeNull();
});
