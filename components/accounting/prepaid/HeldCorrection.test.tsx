/** A correction that is held shows whenever the costs are read, and nothing that is loading or failed is shown as none (SCRUM-1207). */
import { cleanup, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("convex/react", async () => (await import("./__fixtures__/prepaidServer")).prepaidReact());
vi.mock("@/components/ui/sonner", () => ({ toast }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/prepaid",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: () => { throw new Error("not found"); },
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
}));

import { openPart, openRow, openWindow, press, said, type, windowGone, words } from "../cash/__fixtures__/openCash";
import { ACCOUNTANT, calmDay, COMPARED, COSTS, LOOKS_ONLY, NOW, REQUESTS, server } from "./__fixtures__/prepaidServer";

beforeAll(() => {
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView = () => undefined;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  calmDay();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const STATES = ["loading", "failed", "ready"] as const;
const EVERY = STATES.flatMap((costs) => STATES.flatMap((requests) => STATES.map((books) => ({ costs, requests, books }))));
const HELD = {
  "none": null,
  "under way": { line: "Your correction of Showroom insurance was sent, and its answer has not come yet.", button: /^See the correction you sent/ },
  "unanswered": { line: "The answer to your correction of Showroom insurance did not arrive.", button: /^See the correction that had no answer/ },
} as const;

/** Leaves the page with this correction held and no window open. */
async function holding(held: keyof typeof HELD) {
  const view = await openPart("prepaid");
  if (held === "none") return view;
  if (held === "unanswered") {
    server.command.mockRejectedValueOnce(new Error("[CONVEX M(prepaidExpenses:correctSchedule)] [Request ID: 1] Server Error"));
  } else {
    server.command.mockImplementationOnce(() => new Promise(() => undefined));
  }
  const dialog = await openWindow(openRow("Showroom insurance"), /^Money came back or the term changed/);
  within(dialog).getByText("The term changed").click();
  type(dialog, /How many months/, "18");
  type(dialog, /^Why/, "Longer");
  press(dialog, "Record the correction");
  if (held === "unanswered") {
    expect(await said(dialog)).toBe("We sent this correction, but no clear answer came back. It may already be recorded.");
    press(dialog, "Go back");
  } else {
    view.changed(() => { server.permissions = LOOKS_ONLY; });
  }
  await windowGone();
  return view;
}

test.each((["none", "under way", "unanswered"] as const).flatMap((held) => [[held, true], [held, false]] as const))(
  "held: %s, may manage: %s",
  async (held, manages) => {
    const view = await holding(held);
    const good: Record<string, unknown> = { [COSTS]: server.answers[COSTS], [REQUESTS]: server.answers[REQUESTS], [COMPARED]: server.answers[COMPARED] };
    const answer = (name: string, state: (typeof STATES)[number]) => {
      if (state === "loading") return undefined;
      return state === "failed" ? new Error("down") : good[name];
    };
    const wrong: string[] = [];
    for (const { costs, requests, books } of EVERY) {
      view.changed(() => {
        server.permissions = manages ? ACCOUNTANT : LOOKS_ONLY;
        server.answers[COSTS] = answer(COSTS, costs);
        server.answers[REQUESTS] = answer(REQUESTS, requests);
        server.answers[COMPARED] = answer(COMPARED, books);
      });
      const check = (what: string, is: boolean, should: boolean) => {
        if (is !== should) wrong.push(`costs ${costs}, requests ${requests}, books ${books}: ${what} ${is ? "shown" : "missing"}`);
      };
      const top = words(document.getElementById("prepaid-status")!.closest("section"));
      const whole = () => words(document.querySelector("[data-accounting-page]"));
      const read = costs === "ready";
      for (const kind of ["under way", "unanswered"] as const) {
        check(`the line of one ${kind}`, top.includes(HELD[kind].line), read && manages && held === kind);
      }
      check("the calm line", top.includes("Nothing was needed"), read && manages && held === "none" && requests === "ready" && books === "ready");
      check("the failed requests", top.includes("We could not check whether a correction is waiting"), manages && requests === "failed" && costs !== "loading");
      check("the costs being read", top.includes("Checking what was paid in advance"), costs === "loading" || (read && manages && requests === "loading"));
      check("the failed costs", top.includes("We could not load the costs paid in advance."), costs === "failed");
      check("what is left", top.includes("is still to be counted"), read && !(manages && requests === "loading"));
      check("no cost at all", /Nothing paid in advance|has been counted\.|Nothing is left/.test(whole()), false);
      const listed = [...document.querySelectorAll("[data-line-name]")].some((one) => words(one) === "Showroom insurance");
      check("the row", listed, read);
      if (!listed) continue;
      const buttons = within(openRow("Showroom insurance")).queryAllByRole("button").map(words);
      for (const kind of ["under way", "unanswered"] as const) {
        check(`the button of one ${kind}`, buttons.some((one) => HELD[kind].button.test(one)), manages && held === kind);
      }
      const compared = words(openRow("Does it agree with the books?"));
      check("the comparison being read", compared.includes("Comparing with the books"), books === "loading");
      check("the failed comparison", compared.includes("We could not compare this page with the books."), books === "failed");
      check("nothing to compare, or the same", /nothing to compare|Yes, /.test(compared), books === "ready");
    }
    expect(wrong).toEqual([]);
  },
);
