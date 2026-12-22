// SCRUM-1178: when the signed-in explorer holds still, escapes or explores.
import { describe, expect, it } from "vitest";
import { actionMix, explorationPhase, readPageSettled } from "./signedInExploration";

const ORG = "k17abc";
const APP = "http://localhost:3000";

describe("settling before exploring", () => {
  /** A browser tab whose clock and address the test moves. */
  function tab(pathname: string) {
    let now = 0;
    const window = {
      location: { pathname },
      performance: { now: () => now },
    };
    return {
      window,
      at: (ms: number) => {
        now = ms;
      },
    };
  }
  const dealDoc = (header: boolean, loading: boolean) => ({
    querySelectorAll: (selector: string) => ({
      length:
        (header && selector === '[data-testid="deal-header"]') ||
        (loading && selector === '[data-testid="deal-financial-overview-loading"]')
          ? 1
          : 0,
    }),
  });
  const EMPTY = dealDoc(false, false);

  it("holds a page as settling until it is 3 seconds old", () => {
    const t = tab(`/${ORG}/sales`);
    t.at(500);
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
    t.at(3_499);
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
    t.at(3_500);
    expect(readPageSettled(t.window, EMPTY)).toBe(true);
  });

  it("restarts the age on a client-side pathname change", () => {
    const t = tab(`/${ORG}/sales`);
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
    t.at(10_000);
    expect(readPageSettled(t.window, EMPTY)).toBe(true);
    t.window.location.pathname = `/${ORG}/vehicles`;
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
    t.at(13_000);
    expect(readPageSettled(t.window, EMPTY)).toBe(true);
    // And back again: the earlier visit does not count for this one.
    t.window.location.pathname = `/${ORG}/sales`;
    expect(readPageSettled(t.window, EMPTY)).toBe(false);
  });

  it.each(["sales", "applications"])(
    "holds a %s deal page until its facts are ready",
    (kind) => {
      const t = tab(`/${ORG}/${kind}/d1/deal`);
      expect(readPageSettled(t.window, EMPTY)).toBe(false);
      t.at(5_000);
      expect(readPageSettled(t.window, EMPTY)).toBe(false);
      expect(readPageSettled(t.window, dealDoc(true, true))).toBe(false);
      expect(readPageSettled(t.window, dealDoc(true, false))).toBe(true);
    },
  );

  it("still explores a deal page that hangs, after 20 seconds", () => {
    const t = tab(`/${ORG}/sales/d1/deal`);
    readPageSettled(t.window, EMPTY);
    t.at(19_999);
    expect(readPageSettled(t.window, dealDoc(true, true))).toBe(false);
    t.at(20_000);
    expect(readPageSettled(t.window, dealDoc(true, true))).toBe(true);
  });

  it("gives a ready deal page its 3 seconds too", () => {
    const t = tab(`/${ORG}/sales/d1/deal`);
    readPageSettled(t.window, dealDoc(true, false));
    t.at(2_999);
    expect(readPageSettled(t.window, dealDoc(true, false))).toBe(false);
  });

  const phase = (over: Partial<Parameters<typeof explorationPhase>[0]> = {}) =>
    explorationPhase({ origin: APP, appOrigin: APP, offLimits: false, settled: false, ...over });

  it("escapes a page that is off limits at once, and only settles or explores elsewhere", () => {
    expect(phase({ offLimits: true })).toBe("escape");
    expect(phase({ offLimits: true, settled: true })).toBe("escape");
    expect(phase()).toBe("settle");
    expect(phase({ settled: true })).toBe("explore");
  });

  // Bombadil keeps only Back on a URL outside the app, so holding there offers nothing.
  it.each([
    ["the Clerk handshake host", "https://good-cat-12.clerk.accounts.dev"],
    ["an external site", "https://example.com"],
    ["another port", "http://localhost:4000"],
    ["a browser error page", "null"],
  ])("escapes %s without waiting for it to settle", (_name, origin) => {
    expect(phase({ origin })).toBe("escape");
    expect(phase({ origin, settled: true })).toBe("escape");
  });

  it("does not call a page foreign when no app origin was configured", () => {
    expect(phase({ appOrigin: null })).toBe("settle");
  });

  // waitOnce and reload refuse right after a Wait, and a page with no controls
  // and no history has nothing else. Bombadil exits when nothing is offered.
  it("keeps holding on offer while exploring, so no explored page runs out of actions", () => {
    const mix = actionMix({ interact: "interact", leave: "leave", hold: "hold" });
    expect(mix.settle).toEqual([[1, "hold"]]);
    expect(mix.explore.map(([, branch]) => branch)).toContain("hold");
  });

  it("makes leaving about one action in ten, and holding rarer still", () => {
    const { explore } = actionMix({ interact: "interact", leave: "leave", hold: "hold" });
    const total = explore.reduce((sum, [weight]) => sum + weight, 0);
    const share = (name: string) =>
      (explore.find(([, branch]) => branch === name)?.[0] ?? 0) / total;
    expect(share("leave")).toBeGreaterThan(0.08);
    expect(share("leave")).toBeLessThan(0.11);
    expect(share("hold")).toBeGreaterThan(0);
    expect(share("hold")).toBeLessThan(share("leave"));
  });
});
