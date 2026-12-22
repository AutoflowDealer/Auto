// SCRUM-1178: when the signed-in explorer holds still, escapes or explores.
import { describe, expect, it } from "vitest";
import { explorationPhase, readPageSettled } from "./signedInRules";

const ORG = "k17abc";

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

  it("escapes a page that is off limits at once, and only settles or explores elsewhere", () => {
    expect(explorationPhase(false, false)).toBe("escape");
    expect(explorationPhase(false, true)).toBe("escape");
    expect(explorationPhase(true, false)).toBe("settle");
    expect(explorationPhase(true, true)).toBe("explore");
  });
});
