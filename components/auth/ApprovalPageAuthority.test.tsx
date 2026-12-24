import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import ApprovalsPage from "@/app/(dashboard)/[orgId]/approvals/page";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";

const NOTHING = { items: [], cappedKinds: [], unreadKinds: [] };
const state = vi.hoisted(() => ({ role: "ACCOUNTANT", permissionsOverride: null as string[] | null, waiting: undefined as unknown }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never) => {
    const name = getFunctionName(ref);
    const role = DEFAULT_ROLE_TEMPLATES.find((candidate) => candidate.name === state.role);
    if (!role && !state.permissionsOverride) throw new Error("Missing actual role template");
    const permissions: readonly string[] = state.permissionsOverride ?? role!.permissions;
    if (name === "organizations:listMine") return [{ _id: "org-a", name: "Synthetic Dealer" }];
    if (name === "memberships:getMyMembership") return { roleName: role?.name ?? "Synthetic request approver", permissions: [...permissions] };
    if (name === "orgSettings:get") return null;
    if (name === "approvalFeed:waiting") return state.waiting;
    throw new Error("Unexpected network query: " + name);
  };
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: unknown) => (args === "skip" ? undefined : read(ref)),
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, read(query)])),
    useMutation: () => vi.fn(),
  };
});
vi.mock("next/navigation", () => ({ useParams: () => ({ orgId: "org-a" }), usePathname: () => "/org-a/approvals",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
beforeEach(() => { state.role = "ACCOUNTANT"; state.permissionsOverride = null; state.waiting = undefined;
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const mount = () => render(<OrgProvider><LanguageProvider><ApprovalsPage /></LanguageProvider></OrgProvider>);

test.each(["SALES", "RECEPTION"])("%s sees a calm refusal when no approval is theirs to give", (role) => {
  state.role = role;
  mount();
  expect(screen.getByRole("heading", { name: "Access Not Allowed" })).toBeTruthy();
});

test.each(["ACCOUNTANT", "MANAGER"])("%s sees loading, not an empty list, until the answer is here", (role) => {
  state.role = role;
  mount();
  expect(screen.getByTestId("approvals-loading").textContent).toBe("Loading the requests…");
  expect(screen.queryByText("No requests are waiting for you.")).toBeNull();
});

test.each([["ACCOUNTANT", null], ["MANAGER", null], ["REQUEST_ONLY", ["view:org", "approve:requests"]]])(
  "%s is told when nothing waits", (role, permissions) => {
    state.role = role;
    state.permissionsOverride = permissions;
    state.waiting = NOTHING;
    mount();
    expect(screen.getByText("No requests are waiting for you.")).toBeTruthy();
    expect(screen.queryByTestId("approvals-loading")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Access Not Allowed" })).toBeNull();
  });
