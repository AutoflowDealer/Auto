import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { LeadAgentPlayground } from "./LeadAgentPlayground";

const stubs = vi.hoisted(() => ({
  send: vi.fn(),
  locale: "en" as "en" | "ar",
  cars: [{ id: "test-vehicle", label: "2025 BYD Qin L" }],
}));

vi.mock("convex/react", () => ({
  useAction: () => stubs.send,
  useQuery: () => stubs.cars,
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: stubs.locale,
    t: (key: string) => (dictionaries[stubs.locale] as Record<string, string>)[key] ?? key,
  }),
}));

const orgId = "test-org" as Id<"organizations">;

afterEach(() => {
  cleanup();
  stubs.send.mockReset();
  stubs.locale = "en";
  stubs.cars = [{ id: "test-vehicle", label: "2025 BYD Qin L" }];
});

describe("test chat", () => {
  test.each(["en", "ar"] as const)("renders two tester turns and resets in %s", async (locale) => {
    stubs.locale = locale;
    stubs.send.mockResolvedValue({ ok: true, text: "المعرض في عمّان.", handover: false });
    const copy = dictionaries[locale];
    render(<LeadAgentPlayground orgId={orgId} backHref="/social-inbox" />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "test-vehicle" } });
    const input = screen.getByRole("textbox", { name: copy.AiAdminPlaygroundCompose });
    const send = screen.getByRole("button", { name: copy.AiAdminPlaygroundSend });
    for (const message of ["وين المعرض؟", "Can I visit tomorrow?"]) {
      fireEvent.change(input, { target: { value: message } });
      await act(async () => fireEvent.click(send));
      expect(screen.getByText(message)).toBeTruthy();
    }
    expect(stubs.send.mock.calls.map(([args]) => [args.orgId, args.vehicleId, args.isFirstReply])).toEqual([
      [orgId, "test-vehicle", true],
      [orgId, "test-vehicle", false],
    ]);
    expect(screen.getAllByText("المعرض في عمّان.")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: copy.AiAdminPlaygroundReset }));
    expect(screen.queryByText("وين المعرض؟")).toBeNull();
  });

  test("keeps the draft available when the provider cannot answer", async () => {
    stubs.send.mockResolvedValue({ ok: false, reason: "failed" });
    render(<LeadAgentPlayground orgId={orgId} backHref="/social-inbox" />);
    const input = screen.getByRole("textbox", { name: dictionaries.en.AiAdminPlaygroundCompose });
    fireEvent.change(input, { target: { value: "Is it available?" } });
    fireEvent.click(screen.getByRole("button", { name: dictionaries.en.AiAdminPlaygroundSend }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe(dictionaries.en.AiAdminPlaygroundFailed));
    expect(screen.getByDisplayValue("Is it available?")).toBe(input);
  });

  test("keeps the test car when it leaves the available list and clears the conversation on dealership switch", async () => {
    stubs.send.mockResolvedValue({ ok: true, text: "I can help.", handover: false });
    const { rerender } = render(<LeadAgentPlayground orgId={orgId} backHref="/social-inbox" />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "test-vehicle" } });
    const input = screen.getByRole("textbox", { name: dictionaries.en.AiAdminPlaygroundCompose });
    const send = screen.getByRole("button", { name: dictionaries.en.AiAdminPlaygroundSend });
    fireEvent.change(input, { target: { value: "Is it available?" } });
    await act(async () => { fireEvent.click(send); });
    stubs.cars = [];
    rerender(<LeadAgentPlayground orgId={orgId} backHref="/social-inbox" />);
    fireEvent.change(input, { target: { value: "What is the mileage?" } });
    await act(async () => { fireEvent.click(send); });
    expect(stubs.send.mock.lastCall?.[0]).toMatchObject({ vehicleId: "test-vehicle", isFirstReply: false });
    rerender(<LeadAgentPlayground orgId={"other-org" as Id<"organizations">} backHref="/social-inbox" />);
    expect(screen.queryByText("Is it available?")).toBeNull();
    expect(screen.queryByText("What is the mileage?")).toBeNull();
  });
});
