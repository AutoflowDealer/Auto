import { afterEach, expect, test, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { LanguageProvider, useLanguage } from "@/components/providers/LanguageProvider";
import { DealerChat } from "./DealerChat";

const api = vi.hoisted(() => ({ send: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: api.push }) }));
vi.mock("convex/react", () => ({ useAction: () => api.send, useMutation: () => vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const Wording = () => <p>{`wording: ${useLanguage().arabicWording}`}</p>;

/** Shows the chat and returns once its texts are in `wording`. Standard Arabic arrives in its own chunk. */
async function chat(wording: "standard" | "jordanian") {
  const saved: Record<string, string> = { "autoflow-locale": "ar", "autoflow-arabic": wording };
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved[key] ?? null, setItem: vi.fn() });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  render(
    <LanguageProvider>
      <Wording />
      <DealerChat orgId={"org1" as Id<"organizations">} permissions={["view:leads"]} voice={false} owner={false} onExpenseForm={vi.fn()} />
    </LanguageProvider>,
  );
  await screen.findByText(`wording: ${wording}`, undefined, { timeout: 20_000 });
}
function type(message: string) {
  const field = screen.getByRole("textbox");
  fireEvent.change(field, { target: { value: message } });
  fireEvent.keyDown(field, { key: "Enter" });
}

test("with Standard Arabic on, the help names a page and that name opens it", async () => {
  await chat("standard");
  type("الصفحات");
  expect(screen.getAllByText(/العملاء المحتملون/).length).toBeGreaterThan(0);
  type("انتقل إلى العملاء المحتملون");
  expect(api.push).toHaveBeenCalledExactlyOnceWith("/org1/leads");
  expect(api.send).not.toHaveBeenCalled();
}, 30_000);

test("with the usual Arabic on, only the usual name opens the page", async () => {
  await chat("jordanian");
  type("انتقل إلى العملاء المحتملون");
  expect(api.push).not.toHaveBeenCalled();
  type("روح على المهتمين");
  expect(api.push).toHaveBeenCalledExactlyOnceWith("/org1/leads");
});
