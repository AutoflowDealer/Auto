// SCRUM-1177: the trace readers (trace.mjs) the signed-in verdict counts with.
import { describe, expect, it } from "vitest";
import { stateLine } from "./signedInStateLine.fixtures";
import {
  countCarriedOverStates,
  countDealStates,
  countDeniedStates,
  countStatesWhere,
  deniedPaths,
  firstPage,
  settledStatePaths,
} from "./trace.mjs";

const ORG = "k17abc";
const BASE = "http://localhost:3000";

describe("trace readers for the signed-in verdict", () => {
  const line = (url: string) => JSON.stringify({ metadata: { state: { url } } });
  const dump = [
    line(`${BASE}/${ORG}/sales/s1/deal`),
    line(`${BASE}/${ORG}/deals`),
    line("chrome-error://chromewebdata/"),
  ].join("\n");
  it("reads the first page and counts matching on-origin states", () => {
    expect(firstPage(dump)).toEqual({
      origin: BASE,
      pathname: `/${ORG}/sales/s1/deal`,
    });
    expect(firstPage("")).toBeUndefined();
    expect(firstPage(line("chrome-error://x"))).toBeUndefined();
    expect(countStatesWhere(dump, BASE, (p: string) => p.endsWith("/deal"))).toBe(1);
  });
  it("counts only deal states whose workspace loaded (a URL alone is not a deal)", () => {
    const deal = (url: string, facts: unknown) =>
      JSON.stringify({
        metadata: {
          state: { url },
          snapshots: facts === undefined ? [] : [{ name: "dealFacts", value: facts }],
        },
      });
    const text = [
      deal(`${BASE}/${ORG}/sales/s1/deal`, { loaded: false, netProfitFigures: 0 }),
      deal(`${BASE}/${ORG}/sales/s1/deal`, undefined),
      deal(`${BASE}/${ORG}/sales/s1/deal`, { loaded: true, netProfitFigures: 0 }),
      deal(`${BASE}/${ORG}/sales/s1/deal`, { loaded: true, netProfitFigures: 2 }),
      deal(`${BASE}/${ORG}/deals`, { loaded: true, netProfitFigures: 2 }),
      deal("http://evil.test/x/y/deal", { loaded: true, netProfitFigures: 2 }),
    ].join("\n");
    const onDeal = (p: string) => p.endsWith("/deal");
    expect(countDealStates(text, BASE, onDeal, (f: { loaded: boolean }) => f.loaded)).toBe(2);
    expect(
      countDealStates(text, BASE, onDeal, (f: { netProfitFigures: number }) => f.netProfitFigures > 0),
    ).toBe(1);
    expect(countDealStates("", BASE, onDeal, () => true)).toBe(0);
  });
  it("lists the path of every settled on-origin state", () => {
    const text = [
      stateLine(`${BASE}/${ORG}/sales`),
      stateLine(`${BASE}/${ORG}/sales`),
      stateLine(`${BASE}/${ORG}/deals`, [], false, undefined, false),
      line(`${BASE}/${ORG}/leads`),
      stateLine("http://evil.test/x"),
    ].join("\n");
    expect(settledStatePaths(text, BASE)).toEqual([`/${ORG}/sales`, `/${ORG}/sales`]);
  });
  it("takes no denial from a state that had not settled", () => {
    const text = stateLine(`${BASE}/${ORG}/payroll`, [], true, undefined, false);
    expect(countDeniedStates(text, BASE, () => true)).toBe(0);
    expect(deniedPaths(text, BASE)).toEqual([]);
  });
  it("counts the states that showed the denial heading, by path", () => {
    const denied = (url: string, on: boolean) =>
      JSON.stringify({
        metadata: {
          state: { url },
          snapshots: [
            { name: "deniedFacts", value: { denied: on, strayContent: 0 } },
            { name: "pageSettled", value: true },
          ],
        },
      });
    const text = [
      denied(`${BASE}/${ORG}/accounting`, true),
      denied(`${BASE}/${ORG}/accounting`, false),
      denied(`${BASE}/${ORG}/deals`, true),
      line(`${BASE}/${ORG}/accounting`),
      denied("http://evil.test/x", true),
    ].join("\n");
    expect(countDeniedStates(text, BASE, (p: string) => p.endsWith("/accounting"))).toBe(1);
    expect(countDeniedStates("", BASE, () => true)).toBe(0);
  });
});

describe("countCarriedOverStates", () => {
  it("counts the on-origin states that excused leftover content", () => {
    const state = (url: string, carriedContent?: number) =>
      JSON.stringify({
        metadata: {
          state: { url },
          snapshots: [{ name: "deniedFacts", value: { carriedContent } }],
        },
      });
    const dump = [
      state(`${BASE}/${ORG}/leads`, 2),
      state(`${BASE}/${ORG}/leads`, 0),
      state(`${BASE}/${ORG}/leads`),
      state("http://evil.test/x/leads", 2),
      state(`${BASE}/${ORG}/payroll`, 1),
    ].join("\n");
    expect(countCarriedOverStates(dump, BASE)).toBe(2);
    expect(countCarriedOverStates("", BASE)).toBe(0);
  });
});

describe("deniedPaths", () => {
  it("lists only the paths where the denial heading was on screen", () => {
    const dump = [
      stateLine(`${BASE}/${ORG}/payroll`, [], true),
      stateLine(`${BASE}/${ORG}/sales`, [], false),
    ].join("\n");
    expect(deniedPaths(dump, BASE)).toEqual([`/${ORG}/payroll`]);
  });
});
