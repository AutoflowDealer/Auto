import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { mergeRate, parseDays, readMain, report } from "./mergeRate.mjs";

const NOW = new Date("2026-12-23T07:00:00Z");
const commit = (date: string, subject: string, body = "", sha = "a".repeat(40)) => ({ sha, date, subject, body });

describe("mergeRate", () => {
  it("counts squash and merge-commit PRs per complete UTC day and leaves today out", () => {
    const rate = mergeRate([
      commit("2026-12-23T01:00:00Z", "feat: today (#6)"),
      commit("2026-12-23T01:30:00+03:00", "feat: still the 22nd in UTC (#5)"),
      commit("2026-12-22T10:00:00Z", "feat: one (#4)"),
      commit("2026-12-22T09:00:00Z", "a direct commit without a PR"),
      commit("2026-12-21T09:00:00Z", "Merge pull request #3 from owner/branch"),
      commit("2026-12-20T09:00:00Z", "feat: before the window (#1)"),
    ], 2, NOW);
    expect(rate.perDay).toEqual([{ day: "2026-12-21", merged: 1 }, { day: "2026-12-22", merged: 2 }]);
    expect(rate.merged).toBe(3);
    expect(rate.reverts).toEqual([]);
  });

  it.each([
    ["GitHub's title", 'Revert "feat: one" (#3)', ""],
    ["a conventional title", "revert: feat one (#3)", ""],
    ["a conventional title with a scope", "revert(sales)!: feat one (#3)", ""],
    ["the PR title in a merge commit", "Merge pull request #3 from owner/branch", 'Revert "feat: one"'],
    ["another title that names a commit of main", "fix: put it back (#3)", `This reverts commit ${"b".repeat(40)}.`],
  ])("counts a revert by %s", (_name, subject, body) => {
    const rate = mergeRate([
      commit("2026-12-22T10:00:00Z", subject, body),
      commit("2026-10-01T10:00:00Z", "feat: one (#1)", "", "b".repeat(40)),
    ], 1, NOW);
    expect(rate).toMatchObject({ reverts: [subject.startsWith("Merge") ? `#3 ${body}` : subject], unclear: [] });
  });

  it.each([
    ["a branch that reverted its own commit", "feat: two (#4)", `This reverts commit ${"c".repeat(40)}.`],
    ["a title that only starts alike", "Reverted cheque screen keeps its filter (#4)", ""],
    ["a revert title whose commit never reached main", 'Revert "experiment" (#4)', `This reverts commit ${"c".repeat(40)}.`],
    ["a mention inside a sentence", "docs: incident (#4)", `The old text said: This reverts commit ${"b".repeat(40)}.`],
  ])("does not count %s", (_name, subject, body) => {
    const rate = mergeRate([
      commit("2026-12-22T10:00:00Z", subject, body),
      commit("2026-10-01T10:00:00Z", "feat: one (#1)", "", "b".repeat(40)),
    ], 1, NOW);
    expect(rate).toMatchObject({ merged: 1, reverts: [], unclear: [] });
  });

  it("lists a title that can mean a revert or a Revert button, and does not count it", () => {
    const rate = mergeRate([
      commit("2026-12-22T10:00:00Z", "Merge pull request #3 from owner/branch", "Revert the build file to the cloud build\n\nWhy."),
      commit("2026-12-22T09:00:00Z", "Revert button asks for confirmation (#2)"),
    ], 1, NOW);
    expect(rate).toMatchObject({
      merged: 2, reverts: [],
      unclear: ["#3 Revert the build file to the cloud build", "Revert button asks for confirmation (#2)"],
    });
    expect(report(rate)).toContain("not counted, check by hand: 2\n  #3 Revert the build file");
  });

  it("reports the daily average, the revert share and each revert", () => {
    const perDay = [{ day: "2026-12-21", merged: 1 }, { day: "2026-12-22", merged: 3 }];
    expect(report({ perDay, merged: 4, reverts: ["revert: x (#9)"], unclear: [] })).toBe([
      "2026-12-21  1", "2026-12-22  3",
      "merged: 4 PRs, 2.0 a day (target 80)", "reverts: 1 (25.0%)", "  revert: x (#9)",
    ].join("\n"));
    expect(report({ perDay: [{ day: "2026-12-22", merged: 0 }], merged: 0, reverts: [], unclear: [] })).toContain("reverts: 0 (no merges)");
  });
});

describe("parseDays", () => {
  it("takes no argument or one whole number of days from 1 to 366", () => {
    expect([[], ["--days", "1"], ["--days", "366"]].map((args) => parseDays(args))).toEqual([7, 1, 366]);
    const refused = [["--days"], ["--days", "0"], ["--days", "367"], ["--days", "0x1"], ["--days", "1.5"], ["--days", "1", "--days", "2"], ["--week", "1"]];
    expect(refused.map((args) => parseDays(args))).toEqual(refused.map(() => null));
  });
});

describe("readMain", () => {
  let dir = "";
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const git = (cwd: string, ...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: "pipe" });

  it("reads the remote-tracking main, and refuses a shallow clone or a local branch of the same name", () => {
    dir = mkdtempSync(path.join(tmpdir(), "merge-rate-"));
    const source = path.join(dir, "source");
    git(dir, "init", "-q", "-b", "main", source);
    git(source, "commit", "-q", "--allow-empty", "-m", "feat: one (#1)");
    git(source, "commit", "-q", "--allow-empty", "-m", "feat: two (#2)", "-m", "the body");
    git(source, "branch", "origin/main");
    git(source, "branch", "refs/remotes/origin/main");
    expect(() => readMain(source)).toThrow();

    const url = pathToFileURL(source).href;
    git(dir, "clone", "-q", url, "full");
    expect(readMain(path.join(dir, "full")).map(({ subject, body }) => [subject, body]))
      .toEqual([["feat: two (#2)", "the body"], ["feat: one (#1)", ""]]);

    git(dir, "clone", "-q", "--depth=1", url, "shallow");
    expect(() => readMain(path.join(dir, "shallow"))).toThrow(/unshallow/);
  });
});
