import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import AdminLayout from "./layout";

const state = vi.hoisted(() => ({
  pathname: "/admin/organizations/org-a/lead-agent",
  language: "en" as "en" | "ar",
  authenticated: true,
  superAdmin: false,
  replace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => state.pathname,
  useRouter: () => ({ replace: state.replace }),
}));
vi.mock("convex/react", () => ({
  useConvexAuth: () => ({ isAuthenticated: state.authenticated, isLoading: false }),
  useQuery: () => state.superAdmin,
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries[state.language] as Record<string, string>)[key] ?? key,
  }),
}));
vi.mock("@/components/admin/AdminShell", () => ({
  AdminShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/ui/sonner", () => ({ Toaster: () => null }));

beforeEach(() => {
  state.pathname = "/admin/organizations/org-a/lead-agent";
  state.language = "en";
  state.authenticated = true;
  state.superAdmin = false;
  state.replace.mockReset();
});
afterEach(() => cleanup());

const show = () => render(<AdminLayout><p>Private lead review</p></AdminLayout>);

test("a signed-in dealership member sees the lead review refusal without seeing private content", () => {
  show();
  expect(screen.getByRole("heading", { name: "Access Not Allowed" })).toBeTruthy();
  expect(screen.queryByText("Private lead review")).toBeNull();
  expect(state.replace).not.toHaveBeenCalled();
});

test.each(["en", "ar"] as const)("the refused staff page has a safe dashboard exit in %s", (language) => {
  state.language = language;
  show();
  const words = dictionaries[language];
  const link = within(screen.getByRole("banner")).getByRole("link", { name: words.GoToDashboard });
  expect(link.getAttribute("href")).toBe("/dashboard");
  expect(screen.getByRole("heading", { name: words.AccessNotAllowedTitle })).toBeTruthy();
  expect(screen.queryByText("Private lead review")).toBeNull();
  expect(state.replace).not.toHaveBeenCalled();
});

test("a signed-in platform administrator sees the private lead review", () => {
  state.superAdmin = true;
  show();
  expect(screen.getByText("Private lead review")).toBeTruthy();
});

test("signed-out visitors and other refused admin paths keep the dashboard redirect", () => {
  state.authenticated = false;
  const result = show();
  expect(state.replace).toHaveBeenCalledWith("/dashboard");
  expect(screen.queryByText("Private lead review")).toBeNull();
  state.replace.mockClear();
  state.authenticated = true;
  state.pathname = "/admin/organizations/org-a";
  result.rerender(<AdminLayout><p>Other admin content</p></AdminLayout>);
  expect(state.replace).toHaveBeenCalledWith("/dashboard");
  expect(screen.queryByText("Other admin content")).toBeNull();
});
