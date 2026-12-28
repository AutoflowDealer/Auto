import { act, render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, test, vi } from "vitest";
import TeamPage from "@/app/(dashboard)/[orgId]/team/page";
import { MemberPage } from "@/components/team/MemberPage";
import { BranchesClient } from "@/app/(dashboard)/[orgId]/settings/branches/client";
import { Sidebar } from "./Sidebar";
import { TopNav } from "./TopNav";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { MessengerProvider } from "@/components/messages/MessengerContext";
const state = vi.hoisted(() => ({ search: "", reads: {} as Record<string, unknown>, membership: {} as unknown, orgs: [{ _id: "org-a", name: "Dealer" }], members: [] as Array<{
  _id: string; userId: string; userName: string; userEmail: string; roleName: string; isSystemOwnerRole: boolean;
}> }));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never) => {
      const name = getFunctionName(ref);
      if (name === "organizations:listMine") return state.orgs;
      if (name === "memberships:getMyMembership") return state.membership;
      if (name === "notifications:list" || name === "roles:list" || name === "branches:list") return [];
      return null;
    },
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => {
        const name = getFunctionName(query);
        if (name === "memberships:list") return [key, { page: state.members, isDone: true, continueCursor: "" }];
        if (name === "subscriptions:getMySubscription")
          return [key, { planDetails: { name: "Enterprise", nameAr: "Enterprise", gates: { multiBranch: true } } }];
        return [key, state.reads[name]];
      })),
    useMutation: () => vi.fn(),
    useAction: () => vi.fn(),
    usePaginatedQuery: () => ({ results: state.members, status: "Exhausted", loadMore: vi.fn() }),
  };
});
vi.mock("@clerk/nextjs", () => ({ UserButton: () => null }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({ useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting", useSearchParams: () => new URLSearchParams(state.search),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
beforeEach(() => { state.members = []; state.search = ""; state.orgs = [{ _id: "org-a", name: "Dealer" }]; vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
test.each([
  ["reports only", ["view:reports"], "/reports"],
  ["marketplace only", ["marketplace:respond"], "/marketplace/requests"],
] as const)("desktop %s shows one direct link, including the brand check", (_, permissions, route) => {
  state.membership = { isSystemOwnerRole: false, permissions };
  const { container } = render(<OrgProvider><LanguageProvider><Sidebar /></LanguageProvider></OrgProvider>);
  expect(Array.from(container.querySelectorAll("aside a"), a => a.getAttribute("href"))).toEqual(["/org-a" + route]);
});

test.each([[false, true], [true, false]])("the side bar has no scroller; on a short window (%s) its areas start closed", (short, open) => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: short || !query.includes("height <"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  state.membership = { isSystemOwnerRole: true, permissions: ["view:finance", "view:reports"] };
  const { container } = render(<OrgProvider><LanguageProvider><Sidebar /></LanguageProvider></OrgProvider>);
  const classes = Array.from(container.querySelectorAll("aside, aside *"), (part) => part.getAttribute("class") ?? "");
  expect(classes.length).toBeGreaterThan(10);
  expect(classes.filter((names) => /overflow-(?!wrap)|scrollbar/.test(names))).toEqual([]);
  expect(container.querySelector("aside details[open]") !== null).toBe(open);
});

test("the drawer gives way to the side bar when the window grows, and stays closed after", async () => {
  let grown = false;
  const changed = new Set<() => void>();
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return grown && !query.includes("height <"); },
    addEventListener: (_: string, listener: () => void) => changed.add(listener),
    removeEventListener: (_: string, listener: () => void) => changed.delete(listener),
  }));
  const resize = (to: boolean) => act(() => { grown = to; changed.forEach((listener) => listener()); });
  state.membership = { isSystemOwnerRole: true, permissions: ["view:finance", "view:reports"] };
  render(<OrgProvider><LanguageProvider><MessengerProvider><Sidebar /><TopNav /></MessengerProvider></LanguageProvider></OrgProvider>);
  expect(document.querySelector("aside")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Toggle navigation menu" }));
  expect(screen.queryByRole("dialog")).not.toBeNull();
  resize(true);
  expect(screen.queryByRole("dialog")).toBeNull();
  await waitFor(() => expect(document.querySelector("aside")!.contains(document.activeElement)).toBe(true));
  resize(false);
  expect(document.querySelector("aside")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("someone with two dealerships sees which one is open, in the bar and in the menu", () => {
  state.membership = { isSystemOwnerRole: true, permissions: [] };
  state.orgs = [{ _id: "org-b", name: "Desert Cars" }, { _id: "org-a", name: "Dealer" }];
  render(<OrgProvider><LanguageProvider><MessengerProvider><TopNav /></MessengerProvider></LanguageProvider></OrgProvider>);
  const trigger = screen.getByRole("button", { name: "Dealer" });
  // From 640 px up nothing hides the name again.
  for (let box = screen.getByText("Dealer"); box !== trigger; box = box.parentElement!)
    expect(box.className).not.toMatch(/\S:hidden/);
  fireEvent.keyDown(trigger, { key: "Enter" });
  const current = screen.getAllByRole("menuitem").filter((item) => item.hasAttribute("aria-current"));
  expect(current.map((item) => [item.textContent, item.getAttribute("aria-current")])).toEqual([["DDealer", "true"]]);
  expect(current[0].querySelector("svg")).not.toBeNull();
});

describe.each(["desktop", "mobile"] as const)("the number beside Approvals, %s", (surface) => {
  const badge = (answer: unknown, permissions = ["approve:requests"]) => {
    state.reads = { "approvalFeed:waitingCount": answer };
    state.membership = { isSystemOwnerRole: false, permissions };
    render(<OrgProvider><LanguageProvider><MessengerProvider>{surface === "desktop" ? <Sidebar /> : <TopNav />}</MessengerProvider></LanguageProvider></OrgProvider>);
    if (surface === "mobile") fireEvent.click(screen.getByRole("button", { name: "Toggle navigation menu" }));
    return document.querySelector('a[href="/org-a/approvals"]')!.textContent;
  };
  test.each([
    ["the whole count", { count: 12, more: false, unread: false }, "Approvals12"],
    ["a cut count", { count: 100, more: true, unread: false }, "Approvals100+"],
    ["a count with a kind unread", { count: 3, more: false, unread: true }, "Approvals3+"],
    ["nothing found, a kind unread", { count: 0, more: false, unread: true }, "Approvals"],
    ["nothing waiting", { count: 0, more: false, unread: false }, "Approvals"],
    ["no answer yet", undefined, "Approvals"],
  ])("%s", (_, answer, text) => expect(badge(answer)).toBe(text));

  test("a refused read leaves the menu standing, without a number", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(badge(new Error("Forbidden"))).toBe("Approvals");
    vi.restoreAllMocks();
  });

  test("someone who only confirms deposits is given a number too", () => {
    expect(badge({ count: 5, more: false, unread: false }, ["confirm:finance_disbursement"])).toBe("Approvals5");
  });
});

test.each(["desktop", "mobile"] as const)("%s settings links follow qualified authority", (surface) => {
  const mount = () => render(<OrgProvider><LanguageProvider><MessengerProvider>{surface === "desktop" ? <Sidebar /> : <TopNav />}</MessengerProvider></LanguageProvider></OrgProvider>);
  state.membership = { roleName: "OWNER", isSystemOwnerRole: false, permissions: ["view:finance"] };
  const tree = mount();
  if (surface === "mobile") fireEvent.click(screen.getByRole("button", { name: "Toggle navigation menu" }));
  for (const href of ["/settings", "/settings/billing"]) expect(document.querySelector(`a[href="/org-a${href}"]`), href).toBeNull();
  tree.unmount();
  state.membership = { roleName: "Dealer principal", isSystemOwnerRole: true, permissions: ["view:finance"] };
  mount();
  if (surface === "mobile") fireEvent.click(screen.getByRole("button", { name: "Toggle navigation menu" }));
  // The pages behind the entry are compared, role by role, in components/settings/SettingsDoors.test.tsx.
  for (const href of ["/settings", "/settings/billing"]) expect(document.querySelector(`a[href="/org-a${href}"]`), href).not.toBeNull();
});


test.each([
  ["OWNER", false, ["view:users"], false, false],
  ["Dealer principal", true, ["view:users", "manage:users"], true, true],
  ["Delegated manager", false, ["view:users", "manage:users"], true, false],
] as const)("Team controls use resolved permissions and qualified ownership: %s", (roleName, isSystemOwnerRole, permissions, manageUsers, ownerControls) => {
  state.membership = { roleName, isSystemOwnerRole, permissions: [...permissions] };
  const page = <OrgProvider><LanguageProvider><TeamPage /></LanguageProvider></OrgProvider>;
  render(page);
  expect(screen.queryByRole("button", { name: "Add someone new" }) !== null).toBe(manageUsers);
  expect(screen.queryByRole("link", { name: "Roles and permissions" }) !== null).toBe(ownerControls);
  cleanup();
  // The roles have their own address, so the controls there are checked at that address.
  state.search = "tab=roles";
  render(page);
  expect(screen.queryByRole("button", { name: "Sync Role Permissions" }) !== null).toBe(ownerControls);
});

test.each([["OWNER", false], ["Dealer principal", true]] as const)("Team self-change/removal follows qualified member authority: %s", (roleName, qualified) => {
  state.membership = { roleName, userId: "self-user", isSystemOwnerRole: qualified, permissions: ["view:users", "manage:users"] };
  state.members = [{ _id: "self-membership", userId: "self-user", userName: "Self", userEmail: "self@example.test",
    roleName, isSystemOwnerRole: qualified }];
  render(<OrgProvider><LanguageProvider><MemberPage linkValue="self-membership" /></LanguageProvider></OrgProvider>);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("Self");
  // The server lets nobody change his own role (SCRUM-674), and an owner not leave.
  expect(screen.queryByRole("button", { name: /change the role/i, hidden: true })).toBeNull();
  expect(screen.queryByRole("button", { name: /remove/i, hidden: true }) === null).toBe(qualified);
});

test("branch manager choices include qualified custom owners and exclude unqualified OWNER labels", () => {
  state.membership = { roleName: "Principal", isSystemOwnerRole: true, permissions: ["view:users", "manage:users"] };
  state.members = [
    { _id: "false-owner", userId: "false-owner", userName: "Unqualified principal", userEmail: "false@example.test", roleName: "OWNER", isSystemOwnerRole: false },
    { _id: "qualified", userId: "qualified", userName: "Qualified principal", userEmail: "qualified@example.test", roleName: "Principal", isSystemOwnerRole: true },
    { _id: "manager", userId: "manager", userName: "Template manager", userEmail: "manager@example.test", roleName: "MANAGER", isSystemOwnerRole: false },
  ];
  render(<OrgProvider><LanguageProvider><BranchesClient /></LanguageProvider></OrgProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Add a branch" }));
  expect(screen.queryByText("Qualified principal")).not.toBeNull();
  expect(screen.queryByText("Template manager")).not.toBeNull();
  expect(screen.queryByText("Unqualified principal")).toBeNull();
});
