import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { Id } from "@/convex/_generated/dataModel";
import { shadowReply } from "@/test-utils/leadShadowReplyViewFixture";

const stubs = vi.hoisted(() => ({
  access: null as { expiresAt: number } | Error | null,
  memberError: null as Error | null,
  replies: [] as unknown[],
  sent: vi.fn<(name: string, args: unknown) => Promise<unknown>>(),
}));

vi.mock("convex/react", () => ({
  useQuery: () => {
    if (stubs.access instanceof Error) throw stubs.access;
    return stubs.access;
  },
  useMutation: (reference: never) => (args: unknown) => stubs.sent(getFunctionName(reference), args),
  usePaginatedQuery: (reference: never) => {
    if (getFunctionName(reference) === "aiAdmin:listLeadReviewMembers") {
      if (stubs.memberError) throw stubs.memberError;
      return { results: [], status: "Exhausted" };
    }
    return { results: stubs.replies, status: "Exhausted" };
  },
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
    isRtl: false,
    locale: "en",
  }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import { LeadShadowReplies } from "./LeadShadowReplies";

const orgId = "org1" as Id<"organizations">;
const originalMessage = "Can I see the blue car?";
const correctionText = "Suggested appointment reply";
const open = () => render(<LeadShadowReplies orgId={orgId} />);
const verdicts = () => within(screen.getByRole("group", { name: dictionaries.en.AiAdminShadowRateLabel }));
const wrongReply = () => fireEvent.click(verdicts().getByRole("button", { name: "Wrong reply" }));
const editor = () => screen.getByRole("textbox", { name: "Suggested reply" });

beforeEach(() => {
  stubs.access = null;
  stubs.memberError = null;
  stubs.replies = [shadowReply({ originalMessage, correctionText })];
  stubs.sent.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("private review access", () => {
  test("never renders a cached original or correction for an already expired grant", () => {
    stubs.access = { expiresAt: Date.now() - 1 };
    open();
    expect(screen.queryByText(originalMessage)).toBeNull();
    expect(screen.queryByText(correctionText)).toBeNull();
    expect(screen.getByRole("button", { name: "Show customer messages" })).toBeTruthy();
  });

  test("a resumed tab hides expired material even before the delayed timeout runs", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    const expiresAt = Date.now() + 60_000;
    stubs.access = { expiresAt };
    open();
    wrongReply();
    fireEvent.change(editor(), { target: { value: "Unsubmitted private text" } });
    vi.setSystemTime(expiresAt);
    fireEvent(document, new Event("visibilitychange"));
    expect(screen.queryByText(originalMessage)).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Suggested reply" })).toBeNull();
  });

  test("moving the browser clock backwards does not extend access past the scheduled timeout", () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout", "performance"] });
    const start = Date.now();
    stubs.access = { expiresAt: start + 60_000 };
    open();
    wrongReply();
    expect(screen.getByText(originalMessage)).toBeTruthy();
    vi.setSystemTime(start - 300_000);
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.queryByText(originalMessage)).toBeNull();
    expect(screen.queryByRole("textbox", { name: "Suggested reply" })).toBeNull();
  });

  test("marks a successful explicit end as restricted even while the server result is cached", async () => {
    stubs.access = { expiresAt: Date.now() + 60_000 };
    open();
    expect(screen.getByText(originalMessage)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "End review session" }));
    });
    expect(stubs.sent).toHaveBeenCalledWith("adminImpersonation:endImpersonation", undefined);
    expect(screen.queryByText(originalMessage)).toBeNull();
    expect(screen.queryByText(correctionText)).toBeNull();
  });

  test("discards a draft after the server stops returning private data", () => {
    stubs.access = { expiresAt: Date.now() + 60_000 };
    const { rerender } = open();
    wrongReply();
    fireEvent.change(editor(), { target: { value: "Old private draft" } });
    stubs.replies = [shadowReply()];
    rerender(<LeadShadowReplies orgId={orgId} />);
    expect(screen.queryByRole("textbox", { name: "Suggested reply" })).toBeNull();
    stubs.replies = [shadowReply({ originalMessage, correctionText })];
    rerender(<LeadShadowReplies orgId={orgId} />);
    expect(screen.queryByRole("textbox", { name: "Suggested reply" })).toBeNull();
    wrongReply();
    expect(editor()).toHaveProperty("value", correctionText);
  });

  test.each(["active grant", "member picker"] as const)("a failed %s read leaves verdicts usable", (read) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    if (read === "active grant") stubs.access = new Error("raw review access read failure");
    else stubs.memberError = new Error("raw member list read failure");
    open();
    if (read === "member picker") fireEvent.click(screen.getByRole("button", { name: "Show customer messages" }));
    expect(screen.getByRole("alert").textContent).toContain("Could not load review access.");
    expect(verdicts().getByRole("button", { name: "Correct" })).toBeTruthy();
    expect(screen.queryByText(originalMessage)).toBeNull();
    expect(screen.queryByText(/raw .* read failure/)).toBeNull();
  });
});

test("preserves a correction when it is reopened and locks the editor while submitting", () => {
  stubs.access = { expiresAt: Date.now() + 60_000 };
  stubs.sent.mockReturnValue(new Promise(() => {}));
  open();
  wrongReply();
  fireEvent.change(editor(), { target: { value: "A revised answer" } });
  wrongReply();
  expect(editor()).toHaveProperty("value", "A revised answer");
  fireEvent.click(screen.getByRole("button", { name: /^Save$/ }));
  expect(editor()).toHaveProperty("disabled", true);
  expect(screen.getByRole("button", { name: "Cancel" })).toHaveProperty("disabled", true);
});
