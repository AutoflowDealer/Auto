// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TopNav } from "./TopNav";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { MessengerProvider } from "@/components/messages/MessengerContext";

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args?: unknown) => {
      const name = getFunctionName(ref);
      if (name === "notifications:list" && broken.notifications && args !== "skip") {
        throw new Error("[CONVEX Q(notifications:list)] Server Error");
      }
      if (name === "organizations:listMine") return [{ _id: "org-a", name: "Dealer" }];
      if (name === "memberships:getMyMembership") return { roleName: "OWNER", isSystemOwnerRole: false, permissions: ["view:finance"] };
      if (name === "notifications:list") return [];
      return null;
    },
    useQueries: () => ({}),
    useMutation: () => vi.fn(),
    useAction: () => vi.fn(),
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
  };
});
vi.mock("@clerk/nextjs", () => ({ UserButton: () => <span>User menu</span> }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({ useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting", useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
const broken = vi.hoisted(() => ({ assistant: true, whatsNew: false, notifications: false }));
vi.mock("@/components/assistant/ExpenseAssistantButton", () => ({
  ExpenseAssistantButton: () => {
    if (broken.assistant) throw new Error("Could not find public function aiAssistant:getAvailability");
    return null;
  },
}));
vi.mock("@/components/layout/WhatsNewButton", () => ({
  WhatsNewButton: () => {
    if (broken.whatsNew) throw new Error("Could not find public function changelog:getLatestPublishedAt");
    return null;
  },
}));

beforeEach(() => {
  broken.assistant = true;
  broken.whatsNew = false;
  broken.notifications = false;
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("a throwing what's-new button does not unmount the top bar", () => {
  broken.assistant = false;
  broken.whatsNew = true;
  render(<OrgProvider><LanguageProvider><MessengerProvider><TopNav /></MessengerProvider></LanguageProvider></OrgProvider>);
  expect(screen.getByText("User menu")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Toggle navigation menu" })).toBeTruthy();
});

test("a failed notifications read keeps the top bar and a way to the notifications page", async () => {
  broken.assistant = false;
  broken.notifications = true;
  render(<OrgProvider><LanguageProvider><MessengerProvider><TopNav /></MessengerProvider></LanguageProvider></OrgProvider>);
  const link = await screen.findByRole("link", { name: "Notifications" });
  expect(link.getAttribute("href")).toBe("/org-a/notifications");
  // No number: a failed read must not look like a count, zero included.
  expect(link.textContent).not.toMatch(/\d/);
  expect(screen.getByText("User menu")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Toggle navigation menu" })).toBeTruthy();
});

test("a working notifications read shows the bell button, not the fallback link", () => {
  broken.assistant = false;
  render(<OrgProvider><LanguageProvider><MessengerProvider><TopNav /></MessengerProvider></LanguageProvider></OrgProvider>);
  expect(screen.getByRole("button", { name: "Notifications" }).getAttribute("data-bell")).toBe("loaded");
  expect(screen.queryByRole("link", { name: "Notifications" })).toBeNull();
});

test("a throwing expense assistant button does not unmount the top bar", () => {
  render(<OrgProvider><LanguageProvider><MessengerProvider><TopNav /></MessengerProvider></LanguageProvider></OrgProvider>);
  expect(screen.getByText("User menu")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Toggle navigation menu" })).toBeTruthy();
  // The phone drawer mounts its own copy of the button.
  fireEvent.click(screen.getByRole("button", { name: "Toggle navigation menu" }));
  expect(screen.getByText("User menu")).toBeTruthy();
});
