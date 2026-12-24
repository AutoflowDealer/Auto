/**
 * SCRUM-444 F3: two roles open this page. The server decides which requests each one is given; the
 * page must ask only the one read that serves both, and none of the reads that refuse one of them.
 */
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";

const stubs = vi.hoisted(() => ({ asked: [] as string[], permissions: [] as string[], items: [] as unknown[] }));
const answers = vi.hoisted(() => new Map<string, unknown>());
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (reference: never) => {
    const name = getFunctionName(reference);
    if (name !== "memberships:getMyMembership") stubs.asked.push(name);
    return answers.get(name);
  };
  return {
    useQuery: (reference: never, args: unknown) => (args === "skip" ? undefined : read(reference)),
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, read(query)])),
    useMutation: () => async () => null,
  };
});
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (key: string) => key, isRtl: false, locale: "en" }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ code: "JOD" }) }));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => null }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({
    isLoading: false,
    membership: { _id: "m1" },
    hasPermission: (permission: string) => stubs.permissions.includes(permission),
  }),
}));

import ApprovalsPage from "./page";

const open = (permissions: readonly string[], items: unknown[] = []) => {
  stubs.permissions = [...permissions];
  answers.set("memberships:getMyMembership", { permissions: stubs.permissions, isSystemOwnerRole: false });
  answers.set("approvalFeed:waiting", { items, cappedKinds: [], unreadKinds: [] });
  render(<ApprovalsPage />);
};
const of = (role: string) => DEFAULT_ROLE_TEMPLATES.find(({ name }) => name === role)!.permissions;
const deposit = { kind: "DEPOSIT", id: "d1", askedAt: 1, amount: 1500, currency: "JOD", customerName: "Dana", waitsForOther: false };

afterEach(() => {
  cleanup();
  stubs.asked = [];
  answers.clear();
});

test.each(["MANAGER", "ACCOUNTANT"])("the default %s is served by the one read that answers both roles", (role) => {
  open(of(role), [deposit]);
  expect(screen.getByRole("button", { name: "ApvOk_DEPOSIT" })).toBeTruthy();
  expect(new Set(stubs.asked)).toEqual(new Set(["approvalFeed:waiting"]));
});

test("someone who may decide nothing is refused before anything is asked", () => {
  open(["view:org"]);
  expect(stubs.asked).toEqual([]);
  expect(screen.queryByText("ApvTitle")).toBeNull();
});

test("the line under the title promises only what this person decides", () => {
  open(["confirm:finance_disbursement"]);
  expect(screen.getByText("ApvNoteMoney")).toBeTruthy();
  cleanup();
  open(["confirm:finance_disbursement", "approve:requests"]);
  expect(screen.getByText("ApvNote")).toBeTruthy();
});

test("with nothing waiting the page still has a mark that the screen check takes as content", () => {
  open(of("MANAGER"));
  expect(screen.getByTestId("calm-line").textContent).toBe("ApvClear");
  expect(screen.queryAllByRole("button")).toEqual([]);
  expect(screen.queryAllByRole("link")).toEqual([]);
});
