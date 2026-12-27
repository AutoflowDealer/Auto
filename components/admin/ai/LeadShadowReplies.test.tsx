/**
 * The rating screen for the lead agent's shadow replies against a stubbed Convex client: what it
 * asks for, what it saves, and what it says when there is nothing to show. Not a visual check.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { getFunctionName } from "convex/server";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { Id } from "@/convex/_generated/dataModel";

type Page = { results: unknown[]; status: string };

const stubs = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  access: null as { expiresAt: number } | null,
  save: vi.fn<(name: string, args: unknown) => Promise<unknown>>(),
  loadMore: vi.fn<(count: number) => void>(),
  /** Every distinct argument object the list query was asked with, as JSON. */
  asked: new Set<string>(),
  /** Keyed by filter; "all" is the call without one. An Error is thrown, as Convex does in render. */
  pages: new Map<string, unknown>(),
}));

vi.mock("convex/react", () => ({
  useQuery: () => stubs.access,
  useMutation: (reference: never) => (args: unknown) => stubs.save(getFunctionName(reference), args),
  usePaginatedQuery: (_reference: never, args: { filter?: string }) => {
    stubs.asked.add(JSON.stringify(args));
    const page = stubs.pages.get(args.filter ?? "all") ?? { results: [], status: "LoadingFirstPage" };
    if (page instanceof Error) throw page;
    return { ...(page as Page), loadMore: stubs.loadMore };
  },
}));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => (dictionaries[stubs.locale] as Record<string, string>)[key] ?? key,
    isRtl: stubs.locale === "ar",
    locale: stubs.locale,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

import { LeadShadowReplies } from "./LeadShadowReplies";
import { toast } from "@/components/ui/sonner";

const ORG_ID = "org1" as Id<"organizations">;
const RATE = "aiAdmin:rateLeadAgentShadowReply";

const FACTS = {
  vin: "KNACB81CGN5000001",
  status: "AVAILABLE",
  mileage: 45200,
  color: "White",
  transmission: "Automatic",
  inspectionPassed: true,
};

function reply(over: Record<string, unknown> = {}) {
  return {
    _id: "r1",
    _creationTime: Date.UTC(2026, 11, 20, 9, 30),
    platform: "instagram",
    customerName: "Rana Example",
    customerKey: "customer-1",
    vehicleLabel: "2022 Kia Niro",
    vehicleFacts: FACTS,
    status: "recorded",
    locale: "en",
    intents: ["availability"],
    replyText: "The 2022 Kia Niro is still with us.",
    ...over,
  };
}

const failed = (over: Record<string, unknown> = {}) => ({
  _id: "f1",
  _creationTime: Date.UTC(2026, 11, 20, 9, 0),
  platform: "facebook",
  customerName: "Sami Example",
  customerKey: "customer-2",
  status: "failed",
  failureReason: "timeout",
  ...over,
});

const done = (...results: unknown[]): Page => ({ results, status: "Exhausted" });
const show = () => render(<LeadShadowReplies orgId={ORG_ID} />);
/** Opens the "All" list with these replies in it. */
function showAll(...replies: unknown[]) {
  stubs.pages.set("all", done(...replies));
  show();
  fireEvent.click(button(dictionaries[stubs.locale].All));
}
const button = (name: string, scope: HTMLElement = document.body) => within(scope).getByRole("button", { name });
const replyCards = () => Array.from(document.querySelectorAll<HTMLElement>("[data-reply-id]"));
const pressed = (name: string) => button(name).getAttribute("aria-pressed");

beforeEach(() => {
  stubs.locale = "en";
  stubs.access = null;
  stubs.save.mockReset().mockResolvedValue(null);
  stubs.loadMore.mockReset();
  stubs.asked.clear();
  stubs.pages.clear();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

afterEach(() => cleanup());

describe("which replies are listed", () => {
  test("groups by customer identity and puts each original message above its own reply", () => {
    stubs.locale = "ar";
    stubs.access = { expiresAt: Date.now() + 60_000 };
    stubs.pages.set("unrated", done(
      reply({ _id: "r1", originalMessage: "السيارة متوفرة؟", replyText: "نعم، متوفرة." }),
      reply({ _id: "r2", customerKey: "same-name", platform: "facebook" }),
      reply({ _id: "r3", platform: "facebook", originalMessage: "وين المعرض؟", replyText: "المعرض في عمّان." }),
    ));
    show();
    expect(screen.getAllByRole("heading", { name: "Rana Example" })).toHaveLength(2);
    const [first, second, third] = replyCards();
    expect(first?.parentElement).toBe(second?.parentElement);
    expect(first?.parentElement).not.toBe(third?.parentElement);
    expect(within(first).getByText("السيارة متوفرة؟").compareDocumentPosition(
      within(first).getByText("نعم، متوفرة."),
    ) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(second).getByText("وين المعرض؟")).toBeTruthy();
    expect([...stubs.asked]).toContain(JSON.stringify({ orgId: ORG_ID, filter: "unrated", includeOriginalMessages: true }));
  });

  test("opens on the replies that wait for a rating", () => {
    stubs.pages.set("unrated", done(reply()));
    show();
    expect(pressed("To rate")).toBe("true");
    expect([...stubs.asked]).toEqual([JSON.stringify({ orgId: ORG_ID, filter: "unrated" })]);
  });

  test.each([
    ["All", { orgId: ORG_ID }],
    ["Correct", { orgId: ORG_ID, filter: "correct" }],
    ["Wrong fact", { orgId: ORG_ID, filter: "wrong_fact" }],
    ["Wrong reply", { orgId: ORG_ID, filter: "wrong_reply" }],
  ])("%s asks the server for exactly that list", (name, args) => {
    show();
    fireEvent.click(button(name));
    expect(pressed(name)).toBe("true");
    expect(pressed("To rate")).toBe("false");
    expect([...stubs.asked]).toContain(JSON.stringify(args));
  });

  test("loads more only when the server has more", () => {
    stubs.pages.set("unrated", { results: [reply()], status: "CanLoadMore" });
    const { rerender } = show();
    fireEvent.click(button("Load More"));
    expect(stubs.loadMore).toHaveBeenCalledTimes(1);
    stubs.pages.set("unrated", done(reply()));
    rerender(<LeadShadowReplies orgId={ORG_ID} />);
    expect(screen.queryByRole("button", { name: "Load More" })).toBeNull();
  });
});

describe("rating", () => {
  test("opens a correction editor and saves the edited suggestion with the verdict", async () => {
    stubs.access = { expiresAt: Date.now() + 60_000 };
    stubs.pages.set("unrated", done(reply({ originalMessage: "Can I see the car?" })));
    show();
    const card = replyCards()[0];
    fireEvent.click(button("Wrong reply", card));
    const editor = within(card).getByRole("textbox", { name: "Suggested reply" });
    expect(stubs.save).not.toHaveBeenCalled();
    fireEvent.change(editor, { target: { value: "Yes, it's available for a test drive." } });
    fireEvent.click(button("Save", card));
    await waitFor(() => expect(stubs.save.mock.calls).toEqual([[RATE, {
      replyId: "r1", verdict: "wrong_reply", correctionText: "Yes, it's available for a test drive.",
    }]]));
  });

  test("a rater without message access can save the verdict and sees how to enable editing inline", async () => {
    stubs.pages.set("unrated", done(reply({ correctionText: "Private suggestion", originalMessage: null })));
    show();
    const card = replyCards()[0];
    fireEvent.click(button("Wrong reply", card));
    expect(within(card).queryByRole("textbox")).toBeNull();
    expect(within(card).queryByText("Private suggestion")).toBeNull();
    expect(within(card).getByText("Start a review session on this page to edit the suggested reply.")).toBeTruthy();
    fireEvent.click(button("Save rating only", card));
    await waitFor(() => expect(stubs.save.mock.calls).toEqual([[RATE, { replyId: "r1", verdict: "wrong_reply" }]]));
  });
  test.each([
    ["Correct", "correct"],
    ["Wrong fact", "wrong_fact"],
    ["Wrong reply", "wrong_reply"],
  ])("%s is saved for the reply it belongs to", async (name, verdict) => {
    stubs.pages.set("unrated", done(reply({ _id: "r1" }), reply({ _id: "r2" })));
    show();
    const card = replyCards()[1];
    fireEvent.click(button(name, card));
    if (verdict === "wrong_reply") fireEvent.click(button("Save rating only", card));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(stubs.save.mock.calls).toEqual([[RATE, { replyId: "r2", verdict }]]);
  });

  test("shows the current verdict and lets it be changed", async () => {
    showAll(reply({ verdict: "wrong_reply", ratedAt: Date.UTC(2026, 11, 21) }));
    const card = replyCards()[0];
    expect(button("Wrong reply", card).getAttribute("aria-pressed")).toBe("true");
    expect(button("Correct", card).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(button("Correct", card));
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(stubs.save.mock.calls).toEqual([[RATE, { replyId: "r1", verdict: "correct" }]]);
  });

  test("a second press while the first is saving sends nothing", async () => {
    let finish: () => void = () => {};
    stubs.save.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    stubs.pages.set("unrated", done(reply()));
    show();
    const card = replyCards()[0];
    fireEvent.click(button("Correct", card));
    fireEvent.click(button("Wrong fact", card));
    expect(stubs.save).toHaveBeenCalledTimes(1);
    expect(button("Wrong fact", card).getAttribute("aria-disabled")).toBe("true");
    await act(async () => finish());
    expect(button("Wrong fact", card).getAttribute("aria-disabled")).toBe("false");
  });

  test("only the button being saved is busy, and only while it saves", async () => {
    let finish: () => void = () => {};
    stubs.save.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    stubs.pages.set("unrated", done(reply()));
    show();
    const card = replyCards()[0];
    const busy = () =>
      ["Correct", "Wrong fact", "Wrong reply"].filter((name) => button(name, card).getAttribute("aria-busy") === "true");
    fireEvent.click(button("Wrong fact", card));
    expect(busy()).toEqual(["Wrong fact"]);
    await act(async () => finish());
    expect(busy()).toEqual([]);
  });

  test("a failed save keeps the old verdict and says so in the reader's language", async () => {
    stubs.locale = "ar";
    stubs.save.mockRejectedValue(new Error("[CONVEX M(aiAdmin)] server text"));
    showAll(reply({ verdict: "correct" }));
    const card = replyCards()[0];
    fireEvent.click(button("معلومة خاطئة", card));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("لم يُحفظ التقييم. حاول مرة أخرى."));
    expect(toast.success).not.toHaveBeenCalled();
    expect(button("صحيح", card).getAttribute("aria-pressed")).toBe("true");
    expect(button("معلومة خاطئة", card).getAttribute("aria-pressed")).toBe("false");
  });

  test("a failed reply shows why and cannot be rated", () => {
    showAll(failed());
    const card = replyCards()[0];
    expect(within(card).getByText("The AI provider did not answer in time.")).toBeTruthy();
    expect(within(card).queryAllByRole("button")).toEqual([]);
  });
});

describe("keyboard focus after a rated reply leaves the list", () => {
  // Compared as elements: when the focus is lost it is on `body`, whose text holds every card's text.
  const cardWith = (text: string) => screen.getByText(text).closest("li");
  const five = ["r1", "r2", "r3", "r4", "r5"].map((_id) => reply({ _id, replyText: `Text of ${_id}` }));
  const [first, second, third, fourth, fifth] = five;

  /** Lists five replies, rates those at `rated` without the saves finishing, and focuses one of them. */
  function rateAndFocus(rated: number[], focusedAt: number) {
    stubs.save.mockReturnValue(new Promise(() => {}));
    stubs.pages.set("unrated", done(...five));
    const { rerender } = show();
    const correctAt = (index: number) => button("Correct", replyCards()[index]);
    for (const index of rated) {
      correctAt(index).focus();
      fireEvent.click(correctAt(index));
    }
    const focused = correctAt(focusedAt);
    focused.focus();
    const listBecomes = (...remaining: unknown[]) => {
      stubs.pages.set("unrated", done(...remaining));
      rerender(<LeadShadowReplies orgId={ORG_ID} />);
    };
    return { focused, listBecomes };
  }

  /** Rates the reply at `index`, then lets the live list drop it, as Convex does. */
  async function rateAndLeave(index: number, remaining: unknown[]) {
    const { rerender } = show();
    const correct = button("Correct", replyCards()[index]);
    correct.focus();
    fireEvent.click(correct);
    await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(1));
    expect(document.activeElement).toBe(correct);
    stubs.pages.set("unrated", done(...remaining));
    rerender(<LeadShadowReplies orgId={ORG_ID} />);
  }

  test("goes to the reply that took its place", async () => {
    stubs.pages.set("unrated", done(first, second, third));
    await rateAndLeave(1, [first, third]);
    expect(document.activeElement).toBe(cardWith("Text of r3"));
  });

  test("goes to the last reply when the last one was rated", async () => {
    stubs.pages.set("unrated", done(first, second));
    await rateAndLeave(1, [first]);
    expect(document.activeElement).toBe(cardWith("Text of r1"));
  });

  test("still moves on when an earlier rating fails while this one is saving", async () => {
    let failFirst: (error: Error) => void = () => {};
    stubs.save
      .mockReturnValueOnce(new Promise((_, reject) => { failFirst = reject; }))
      .mockResolvedValueOnce(null);
    stubs.pages.set("unrated", done(first, second, third));
    const { rerender } = show();
    const cards = replyCards();
    fireEvent.click(button("Correct", cards[0]));
    const correct = button("Correct", cards[1]);
    correct.focus();
    fireEvent.click(correct);
    await act(async () => failFirst(new Error("server text")));
    stubs.pages.set("unrated", done(first, third));
    rerender(<LeadShadowReplies orgId={ORG_ID} />);
    expect(document.activeElement).toBe(cardWith("Text of r3"));
  });

  describe("with two ratings saving at once", () => {
    test("moves on when the first one rated leaves first", () => {
      const { listBecomes } = rateAndFocus([0, 1], 0);
      listBecomes(second, third, fourth, fifth);
      expect(document.activeElement).toBe(cardWith("Text of r2"));
    });

    test("keeps the right place after a reply above has left", () => {
      const { listBecomes } = rateAndFocus([0, 1], 1);
      listBecomes(second, third, fourth, fifth);
      listBecomes(third, fourth, fifth);
      expect(document.activeElement).toBe(cardWith("Text of r3"));
    });

    test("goes to the next reply when both leave together", () => {
      const { listBecomes } = rateAndFocus([0, 1], 1);
      listBecomes(third, fourth, fifth);
      expect(document.activeElement).toBe(cardWith("Text of r3"));
    });

    test("goes on from the reply that held the focus, not from the first one to leave", () => {
      const { listBecomes } = rateAndFocus([0, 2], 2);
      listBecomes(second, fourth, fifth);
      expect(document.activeElement).toBe(cardWith("Text of r4"));
    });
  });

  describe("when the list grows as the reply leaves", () => {
    const [newest, sixth, seventh] = ["r0", "r6", "r7"].map((_id) => reply({ _id, replyText: `Text of ${_id}` }));

    test("the last one goes on to the first older reply just loaded", () => {
      const { listBecomes } = rateAndFocus([4], 4);
      listBecomes(newest, first, second, third, fourth, sixth, seventh);
      expect(document.activeElement).toBe(cardWith("Text of r6"));
    });

    test("it goes to the first reply when no earlier one is left", () => {
      const { listBecomes } = rateAndFocus([4], 4);
      listBecomes(sixth, seventh);
      expect(document.activeElement).toBe(cardWith("Text of r6"));
    });

    test("a new reply on top does not take the place of the next one", () => {
      const { listBecomes } = rateAndFocus([0], 0);
      listBecomes(newest, second, third, fourth, fifth);
      expect(document.activeElement).toBe(cardWith("Text of r2"));
    });
  });

  describe("when Load More is pressed", () => {
    /** Presses the button with the focus on it, then lets the server answer as Convex does. */
    function pressLoadMore() {
      stubs.pages.set("unrated", { results: [first, second], status: "CanLoadMore" });
      const { rerender } = show();
      const more = button("Load More");
      more.focus();
      fireEvent.click(more);
      const answer = (page: Page) => {
        stubs.pages.set("unrated", page);
        rerender(<LeadShadowReplies orgId={ORG_ID} />);
      };
      answer({ results: [first, second], status: "LoadingMore" });
      return { more, answer };
    }

    test("the focus stays on the button while there is more, then goes to the first new reply", () => {
      const { more, answer } = pressLoadMore();
      answer({ results: [first, second, third], status: "CanLoadMore" });
      expect(document.activeElement).toBe(more);
      answer(done(first, second, third, fourth, fifth));
      expect(document.activeElement).toBe(cardWith("Text of r4"));
    });

    test("the focus goes to the last reply when the last page was empty", () => {
      const { answer } = pressLoadMore();
      answer(done(first, second));
      expect(document.activeElement).toBe(cardWith("Text of r2"));
    });

    test("the focus stays away after a click on empty space", () => {
      const { more, answer } = pressLoadMore();
      more.blur();
      answer(done(first, second, third));
      expect(document.activeElement).toBe(document.body);
    });
  });

  test("stays away after a click on empty space, so the page does not jump", () => {
    const { focused, listBecomes } = rateAndFocus([0], 0);
    focused.blur();
    listBecomes(second, third, fourth, fifth);
    expect(document.activeElement).toBe(document.body);
  });

  test("a reply that arrives after the list emptied does not take the focus", () => {
    const { listBecomes } = rateAndFocus([0], 0);
    listBecomes();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    listBecomes(second);
    expect(document.activeElement).toBe(document.body);
  });

  test("still moves on when the person was in another window as the reply left", () => {
    const { focused, listBecomes } = rateAndFocus([0], 0);
    // Leaving the window fires the event, but the document keeps its active element.
    fireEvent.focusOut(focused);
    expect(document.activeElement).toBe(focused);
    listBecomes(second, third, fourth, fifth);
    expect(document.activeElement).toBe(cardWith("Text of r2"));
  });

  test("goes to the empty message when nothing is left", async () => {
    stubs.pages.set("unrated", done(reply()));
    stubs.pages.set("all", done(reply({ verdict: "correct" })));
    await rateAndLeave(0, []);
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.contains(screen.getByText("No reply is waiting for a rating."))).toBe(true);
  });
});

describe("what a card shows", () => {
  test("the reply keeps its own direction whatever the screen language is", () => {
    stubs.pages.set("unrated", done(
      reply({ _id: "r1", locale: "ar", replyText: "السيارة ما زالت متوفرة." }),
      reply({ _id: "r2", locale: "en", replyText: "The car is still here." }),
    ));
    show();
    const arabic = screen.getByText("السيارة ما زالت متوفرة.");
    expect([arabic.getAttribute("dir"), arabic.getAttribute("lang")]).toEqual(["rtl", "ar"]);
    cleanup();

    stubs.locale = "ar";
    show();
    const english = screen.getByText("The car is still here.");
    expect([english.getAttribute("dir"), english.getAttribute("lang")]).toEqual(["ltr", "en"]);
  });

  test("a car reply lists the stored facts", () => {
    stubs.pages.set("unrated", done(reply()));
    show();
    const facts = Object.fromEntries(
      screen.getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent])
    );
    expect(facts).toMatchObject({
      Status: "Available",
      Mileage: "45,200 km",
      Color: "White",
      Transmission: "Automatic",
      Inspection: "Passed",
      VIN: "KNACB81CGN5000001",
    });
  });

  test("missing name, VIN and inspection are said plainly", () => {
    stubs.pages.set("unrated", done(
      reply({ customerName: null, vehicleFacts: { ...FACTS, vin: undefined, inspectionPassed: false } })
    ));
    show();
    expect(screen.getByText("Name not available")).toBeTruthy();
    expect(screen.getByText("VIN").nextElementSibling?.textContent).toBe("Not recorded");
    expect(screen.getByText("Inspection").nextElementSibling?.textContent).toBe("No verified pass");
  });

  test("says that the facts were not recorded only when the reply was about a car", () => {
    const missing = "The car's facts were not recorded with this reply.";
    stubs.pages.set("unrated", done(reply({ vehicleFacts: undefined })));
    show();
    expect(screen.getByText(missing)).toBeTruthy();
    cleanup();

    stubs.pages.set("unrated", done(reply({ vehicleFacts: undefined, vehicleLabel: undefined })));
    show();
    expect(screen.queryByText(missing)).toBeNull();
  });

  test("shows handover, the visit request, and a reply that would have sent nothing", () => {
    stubs.pages.set("unrated", done(
      reply({ replyText: "", handover: true, visitRequest: { date: "2026-12-28", time: "14:30" } })
    ));
    show();
    expect(screen.getByText("It would have sent nothing.")).toBeTruthy();
    expect(screen.getByText("Would hand over to a person")).toBeTruthy();
    expect(screen.getByText("2026-12-28 14:30")).toBeTruthy();
  });

  test("values this screen does not know yet are shown as they are", () => {
    showAll(
      reply({
        platform: "telegram",
        intents: ["warranty"],
        locale: undefined,
        vehicleFacts: { ...FACTS, status: "ON_LOAN", transmission: "CVT" },
      }),
      // Free text on the vehicle, and also the name of a property every object has.
      reply({ _id: "r2", vehicleFacts: { ...FACTS, transmission: "constructor" } }),
      failed({ failureReason: "new_reason" }),
      failed({ _id: "f2", failureReason: undefined }),
    );
    for (const raw of ["warranty", "ON_LOAN", "CVT", "constructor", "new_reason", "The reason was not recorded."]) {
      expect(screen.getByText(raw)).toBeTruthy();
    }
    expect(screen.getByText(/telegram/)).toBeTruthy();
  });
});

describe("nothing to show", () => {
  const NONE_YET = "No replies yet.";
  const NONE_WAITING = "No reply is waiting for a rating.";

  test("says nothing about emptiness while a read is pending", () => {
    show();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText(NONE_YET)).toBeNull();
    cleanup();

    // The rating list has answered; whether any reply exists has not.
    stubs.pages.set("unrated", done());
    show();
    expect(screen.getByRole("status")).toBeTruthy();
    expect(screen.queryByText(NONE_YET)).toBeNull();
    expect(screen.queryByText(NONE_WAITING)).toBeNull();
  });

  test("tells an all-rated dealership from one with no replies", () => {
    stubs.pages.set("unrated", done());
    stubs.pages.set("all", done(reply({ verdict: "correct" })));
    show();
    expect(screen.getByText(NONE_WAITING)).toBeTruthy();
    expect(screen.queryByText(NONE_YET)).toBeNull();
    cleanup();

    stubs.pages.set("all", done());
    show();
    expect(screen.getByText(NONE_YET)).toBeTruthy();
    expect(screen.queryByText(NONE_WAITING)).toBeNull();
  });

  test("an empty wrong-fact list does not read as proof", () => {
    stubs.pages.set("unrated", done(reply()));
    stubs.pages.set("wrong_fact", done());
    show();
    fireEvent.click(button("Wrong fact", screen.getByRole("group", { name: "Show replies" })));
    expect(screen.getByText('This proves nothing while replies still wait under "To rate".')).toBeTruthy();
  });

  test("an empty page with more behind it is not called empty", () => {
    stubs.pages.set("unrated", { results: [], status: "CanLoadMore" });
    // Answered, so calling the list empty too early would show a message and not a pending read.
    stubs.pages.set("all", done(reply({ verdict: "correct" })));
    show();
    expect(screen.queryByText(NONE_WAITING)).toBeNull();
    expect(screen.queryByText(NONE_YET)).toBeNull();
    expect(button("Load More")).toBeTruthy();
  });

  test("a dealership is not said to have no replies before its list has ended", () => {
    stubs.pages.set("unrated", done());
    stubs.pages.set("all", { results: [], status: "CanLoadMore" });
    show();
    expect(screen.queryByText(NONE_YET)).toBeNull();
    expect(screen.getByText(NONE_WAITING)).toBeTruthy();
  });

  test("a failed read offers a retry and leaves the filters usable", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    stubs.pages.set("unrated", new Error("server text"));
    stubs.pages.set("correct", done(reply({ verdict: "correct" })));
    show();
    expect(screen.getByRole("alert").textContent).toContain("The replies could not be loaded.");
    expect(document.body.textContent).not.toContain("server text");

    fireEvent.click(button("Correct"));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(button("To rate"));
    stubs.pages.set("unrated", done(reply()));
    fireEvent.click(button("Try again"));
    expect(replyCards()[0]).toBeTruthy();
    log.mockRestore();
  });
});
