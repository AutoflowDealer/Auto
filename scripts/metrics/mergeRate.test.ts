import { describe, expect, it } from "vitest";
import { mergeRate, report } from "./mergeRate.mjs";

const NOW = new Date("2026-12-23T07:00:00Z");
const commit = (date: string, subject: string, body = "", sha = "a".repeat(40)) => ({ sha, date, subject, body });

describe("mergeRate", () => {
  it("counts merged PRs per complete UTC day and leaves today out", () => {
    const rate = mergeRate([
      commit("2026-12-23T01:00:00Z", "feat: today (#5)"),
      commit("2026-12-23T01:30:00+03:00", "feat: still the 22nd in UTC (#4)"),
      commit("2026-12-22T10:00:00Z", "feat: one (#3)"),
      commit("2026-12-22T09:00:00Z", "a direct commit without a PR"),
      commit("2026-12-20T09:00:00Z", "feat: before the window (#1)"),
    ], 2, NOW);
    expect(rate.perDay).toEqual([{ day: "2026-12-21", merged: 0 }, { day: "2026-12-22", merged: 2 }]);
    expect(rate.merged).toBe(2);
    expect(rate.reverts).toEqual([]);
  });

  it.each([
    ["GitHub's title", 'Revert "feat: one" (#3)', ""],
    ["a conventional title", "revert: feat one (#3)", ""],
    ["another title that names a commit of main", "fix: put it back (#3)", `This reverts commit ${"b".repeat(40)}.`],
  ])("counts a revert by %s", (_name, subject, body) => {
    const rate = mergeRate([
      commit("2026-12-22T10:00:00Z", subject, body),
      commit("2026-10-01T10:00:00Z", "feat: one (#1)", "", "b".repeat(40)),
    ], 1, NOW);
    expect(rate.reverts).toEqual([subject]);
  });

  it("does not count a branch that reverted its own commit, or a title that only starts alike", () => {
    const rate = mergeRate([
      commit("2026-12-22T10:00:00Z", "feat: two (#4)", `This reverts commit ${"c".repeat(40)}.`),
      commit("2026-12-22T09:00:00Z", "Reverted cheque screen keeps its filter (#3)"),
    ], 1, NOW);
    expect(rate).toMatchObject({ merged: 2, reverts: [] });
  });

  it("reports the daily average, the revert share and each revert", () => {
    const perDay = [{ day: "2026-12-21", merged: 1 }, { day: "2026-12-22", merged: 3 }];
    expect(report({ perDay, merged: 4, reverts: ["revert: x (#9)"] })).toBe([
      "2026-12-21  1", "2026-12-22  3",
      "merged: 4 PRs, 2.0 a day (target 80)", "reverts: 1 (25.0%)", "  revert: x (#9)",
    ].join("\n"));
    expect(report({ perDay: [{ day: "2026-12-22", merged: 0 }], merged: 0, reverts: [] })).toContain("reverts: 0 (no merges)");
  });
});
