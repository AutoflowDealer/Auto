// SCRUM-1151: admission runs before any suite result exists. That expected state
// must not fail the job; every other non-pass still does.
import { afterEach, describe, expect, it, vi } from "vitest";
import { scenario } from "../../test-utils/trustedPrE2eGateCliScenario";
import { reportVerdict } from "./trustedPrE2eGateCli.mjs";

const AWAITING =
  "Awaiting the trusted authenticated suite; the head stays uncertified until finish.";

function report(verdict: Parameters<typeof reportVerdict>[0]) {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  return { exitCode: reportVerdict(verdict), lines: log.mock.calls.flat() };
}

describe("admission while the trusted suite result is pending", () => {
  afterEach(() => vi.restoreAllMocks());

  it("exits 0 with a log line for an in-scope same-repository head and leaves the record red", async () => {
    const { verdict, records } = await scenario({ files: ["app/page.tsx"] });
    expect(report(verdict)).toEqual({ exitCode: 0, lines: [AWAITING] });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ status: "completed", conclusion: "failure" });
  });

  it.each<[string, Parameters<typeof scenario>[0]]>([
    ["in-scope fork", { files: ["app/page.tsx"], fork: true }],
    ["incomplete file inventory", { files: ["app/page.tsx"], incomplete: true }],
    ["stale head", { files: ["app/page.tsx"], prPatch: { head: { sha: "c".repeat(40) } } }],
    ["unconfirmed gate record", { files: ["app/page.tsx"], listingLag: 99, ownReadFails: true }],
    ["finish without a suite result", { files: ["app/page.tsx"], mode: "finish", envOverride: { E2E_RESULT: undefined } }],
  ])("still exits 1 for %s", async (_label, options) => {
    const { verdict } = await scenario(options);
    expect(report(verdict)).toEqual({ exitCode: 1, lines: [] });
  });
});
