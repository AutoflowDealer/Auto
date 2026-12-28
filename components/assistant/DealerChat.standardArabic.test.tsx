import { afterEach, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { DealerChat } from "./DealerChat";

const api = vi.hoisted(() => ({ send: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }));
vi.mock("convex/react", () => ({ useAction: () => api.send, useMutation: () => vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function chat(wording: string) {
  const saved: Record<string, string> = { "autoflow-locale": "ar", "autoflow-arabic": wording };
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved[key] ?? null, setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  render(
    <LanguageProvider>
      <DealerChat orgId={"org1" as Id<"organizations">} permissions={["view:leads"]} voice={false} owner={false} onExpenseForm={vi.fn()} />
    </LanguageProvider>,
  );
}
function type(message: string) {
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: message } });
  fireEvent.keyDown(field, { key: "Enter" });
}

test("with Standard Arabic on, the help names a page and that name opens it", async () => {
  await chat("standard");
  // The real texts arrive in their own chunk.
  await waitFor(() => {
    type("الصفحات");
    expect(screen.getAllByText(/العملاء المحتملون/).length).toBeGreaterThan(0);
  }, { timeout: 20_000 });
  type("انتقل إلى العملاء المحتملون");
  expect(api.push).toHaveBeenCalledExactlyOnceWith("/org1/leads");
  expect(api.send).not.toHaveBeenCalled();
});

test("with the usual Arabic on, only the usual name opens the page", async () => {
  await chat("jordanian");
  type("انتقل إلى العملاء المحتملون");
  expect(api.push).not.toHaveBeenCalled();
  type("روح على المهتمين");
  expect(api.push).toHaveBeenCalledExactlyOnceWith("/org1/leads");
});
