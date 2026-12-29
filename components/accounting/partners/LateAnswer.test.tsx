/** Partner money whose answer was lost, or came after its window was closed and opened again (SCRUM-1207). */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const { toast } = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("convex/react", async () => (await import("./__fixtures__/partnersServer")).convexReact());
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/partners",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { LOOKS_ONLY, NOW, sentTo, server } from "../cash/__fixtures__/cashServer";
import { openPart, openRow, openWindow, press, type, windowGone, words } from "../cash/__fixtures__/openCash";
import { ADD, partner, PARTNERS, rana, RECORD, usualDay } from "./__fixtures__/partnersServer";

const LOST = new Error("[CONVEX M(partnerEquity:recordEquityMovement)] [Request ID: 1] Server Error");
const EARLIER = "try got no answer. Look at the movements before you record something else.";
type Button = "Put money in" | "Took money out";
type Change = (change: () => void) => void;

const dialog = () => screen.getByRole("dialog");
const choose = (name: string) => fireEvent.click(within(dialog()).getByLabelText(name));
const field = (label: RegExp) => within(dialog()).getByLabelText<HTMLInputElement>(label);
const pressNext = (name: string) => waitFor(() => press(dialog(), name));
const start = (button: Button) => openWindow(openRow("Sami"), new RegExp(`^${button}`));
const shareIs = (balanceMinor: number) => { server.answers[PARTNERS] = [partner({ balanceMinor }), rana()]; };
const keys = (command: string) => sentTo(command).map(({ idempotencyKey }) => idempotencyKey);
/** Lets an answer that has come reach the page. */
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });

async function toReview(amount: string, button: Button = "Put money in") {
  await start(button);
  // The same text over itself is no change, so the field is emptied first.
  type(dialog(), /How much/, "");
  type(dialog(), /How much/, amount);
  choose("Cash");
  press(dialog(), "Review");
  await within(dialog()).findByRole("button", { name: "Record it" });
}
/** Sends the review, loses its answer and closes the window. */
async function loseAnswer() {
  server.command.mockRejectedValueOnce(LOST);
  press(dialog(), "Record it");
  await within(dialog()).findByText(/No answer came/);
  await within(dialog()).findByRole("button", { name: "Record it" });
  press(dialog(), "Go back");
  await windowGone();
}
/** Holds the next answer back until it is told what it is. */
function holdAnswer() {
  let resolve = (_: unknown) => {};
  let reject = (_: unknown) => {};
  server.command.mockImplementationOnce(() => new Promise((yes, no) => { resolve = yes; reject = no; }));
  return { ok: () => resolve("ok"), lose: () => reject(LOST) };
}
/** Presses the button, and takes the right to record away and gives it back while no answer has come. */
async function underWay(name: string, changed: Change) {
  const answer = holdAnswer();
  press(dialog(), name);
  const before = server.permissions;
  changed(() => { server.permissions = LOOKS_ONLY; });
  await windowGone();
  changed(() => { server.permissions = before; });
  return answer;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  toast.success.mockReset();
  usualDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("two draws whose answers were lost are each sent again with their own key, also when nothing is left", async () => {
  shareIs(100_000);
  const { changed } = await openPart("partners");
  await toReview("60", "Took money out");
  await loseAnswer();
  await toReview("40", "Took money out");
  await loseAnswer();
  changed(() => shareIs(0));
  await toReview("60", "Took money out");
  expect(words(dialog())).toContain("No answer came");
  expect(words(dialog())).toContain(EARLIER);
  press(dialog(), "Record it");
  await windowGone();
  await toReview("40", "Took money out");
  expect(words(dialog())).toContain("No answer came");
  expect(words(dialog())).not.toContain(EARLIER);
  press(dialog(), "Record it");
  await windowGone();
  const [sixty, forty, sixtyAgain, fortyAgain] = keys(RECORD);
  expect(sentTo(RECORD).map(({ amountMinor }) => amountMinor)).toEqual([60_000, 40_000, 60_000, 40_000]);
  expect([sixtyAgain, fortyAgain]).toEqual([sixty, forty]);
  expect(forty).not.toBe(sixty);
});

test("a refused repeat of a full draw is still a repeat once the right to record is given back", async () => {
  shareIs(100_000);
  const { changed } = await openPart("partners");
  await toReview("100", "Took money out");
  await loseAnswer();
  changed(() => shareIs(0));
  await toReview("100", "Took money out");
  server.command.mockRejectedValueOnce(new ConvexError("You may not record this."));
  press(dialog(), "Record it");
  await within(dialog()).findByText("You may not record this.");
  expect(words(dialog())).toContain("No answer came");
  await pressNext("Change it");
  expect(field(/How much/).value).toBe("100");
  const before = server.permissions;
  changed(() => { server.permissions = LOOKS_ONLY; });
  await windowGone();
  changed(() => { server.permissions = before; });
  await toReview("100", "Took money out");
  expect(words(dialog())).toContain("No answer came");
  press(dialog(), "Record it");
  await windowGone();
  const [first, ...again] = keys(RECORD);
  expect(again).toEqual([first, first]);
});

test("a movement that is recorded leaves another one whose answer was lost remembered", async () => {
  await openPart("partners");
  await toReview("60");
  await loseAnswer();
  await toReview("40");
  expect(words(dialog())).toContain(EARLIER);
  press(dialog(), "Record it");
  await windowGone();
  await toReview("7");
  expect(words(dialog())).toContain(EARLIER);
  press(dialog(), "Change it");
  type(dialog(), /How much/, "60");
  press(dialog(), "Review");
  await within(dialog()).findByText(/No answer came/);
  await pressNext("Record it");
  await windowGone();
  const [sixty, , again] = keys(RECORD);
  expect(again).toBe(sixty);
});

test("a success that comes late leaves notes that were changed since", async () => {
  const { changed } = await openPart("partners");
  await toReview("60");
  const { ok } = await underWay("Record it", changed);
  await start("Put money in");
  type(dialog(), /Notes/, "For the new lot");
  ok();
  await settle();
  expect(field(/Notes/).value).toBe("For the new lot");
  expect(field(/How much/).value).toBe("60");
});

test("a review that was opened again is not shown after a late success, and the next one uses the share of then", async () => {
  const { changed } = await openPart("partners");
  await toReview("60");
  const { ok } = await underWay("Record it", changed);
  await start("Put money in");
  press(dialog(), "Review");
  await within(dialog()).findByRole("button", { name: "Record it" });
  ok();
  await settle();
  changed(() => shareIs(75_060_000));
  type(dialog(), /How much/, "60");
  choose("Cash");
  expect(field(/How much/).value).toBe("60");
  press(dialog(), "Review");
  await waitFor(() => expect(words(dialog())).toContain("the share becomes 75,120 JOD."));
});

test("an old answer does not empty the same figures typed after the draft was emptied", async () => {
  const { changed } = await openPart("partners");
  await toReview("60");
  const first = await underWay("Record it", changed);
  await start("Put money in");
  press(dialog(), "Review");
  await pressNext("Record it");
  await windowGone();
  await toReview("60");
  first.ok();
  await settle();
  expect(words(dialog())).toContain("60 JOD goes into the cash box.");
});

test("a review of a new partner that was opened again is not shown after a late success", async () => {
  const { changed } = await openPart("partners");
  const open = () => openWindow(document.body, "Add a partner");
  await open();
  type(dialog(), /^Name/, "Huda");
  choose("No");
  press(dialog(), "Review");
  await within(dialog()).findByText(/without money/);
  const { ok } = await underWay("Add the partner", changed);
  await open();
  press(dialog(), "Review");
  await within(dialog()).findByText(/without money/);
  ok();
  await settle();
  choose("No");
  type(dialog(), /^Name/, "Om");
  expect(field(/^Name/).value).toBe("Om");
  expect(within(dialog()).queryByText(/without money/)).toBeNull();
  expect(sentTo(ADD)).toHaveLength(1);
});

test("a repeat that is reviewed again is not a review any more once the one under way is recorded", async () => {
  const { changed } = await openPart("partners");
  await toReview("60");
  await loseAnswer();
  await toReview("60");
  const { ok } = await underWay("Record it", changed);
  await toReview("60");
  expect(words(dialog())).toContain("No answer came");
  ok();
  await settle();
  expect(within(dialog()).queryByRole("button", { name: "Record it" })).toBeNull();
  expect(field(/How much/).value).toBe("60");
  press(dialog(), "Review");
  await within(dialog()).findByText(/cannot be undone/);
  expect(words(dialog())).not.toContain("No answer came");
  expect(sentTo(RECORD)).toHaveLength(2);
});

test("a repeat of a new partner that is reviewed again is not a review any more once the one under way is recorded", async () => {
  const { changed } = await openPart("partners");
  const review = async () => {
    await openWindow(document.body, "Add a partner");
    type(dialog(), /^Name/, "");
    type(dialog(), /^Name/, "Huda");
    choose("No");
    press(dialog(), "Review");
    await within(dialog()).findByText(/without money/);
  };
  await review();
  server.command.mockRejectedValueOnce(LOST);
  press(dialog(), "Add the partner");
  await within(dialog()).findByText(/No answer came/);
  await within(dialog()).findByRole("button", { name: "Add the partner" });
  press(dialog(), "Go back");
  await windowGone();
  await review();
  const { ok } = await underWay("Add the partner", changed);
  await review();
  expect(words(dialog())).toContain("No answer came");
  ok();
  await settle();
  expect(within(dialog()).queryByRole("button", { name: "Add the partner" })).toBeNull();
  expect(field(/^Name/).value).toBe("Huda");
  press(dialog(), "Review");
  await within(dialog()).findByText(/without money/);
  expect(words(dialog())).not.toContain("No answer came");
  expect(sentTo(ADD)).toHaveLength(2);
});

test("once the first answer says it is recorded, a repeat under way whose answer is lost is not left to be sent as new", async () => {
  const { changed } = await openPart("partners");
  await toReview("60");
  const first = await underWay("Record it", changed);
  await toReview("60");
  const repeat = holdAnswer();
  press(dialog(), "Record it");
  first.ok();
  await settle();
  repeat.lose();
  await windowGone();
  const [one, two] = keys(RECORD);
  expect(two).toBe(one);
  await start("Put money in");
  expect(field(/How much/).value).toBe("");
});
