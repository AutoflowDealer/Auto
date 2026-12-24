import { describe, expect, test } from "vitest";
import { gitSteps } from "./skillGate.mjs";

const stepsOf = (command: string) =>
  gitSteps(command).map((s) => ({ step: s.step, dirs: s.dirs, unknown: s.unknown }));

describe("quotes around a git step (SCRUM-1239)", () => {
  test.each([
    String.raw`echo \"; git push origin HEAD; echo \"`,
    String.raw`echo "a \" b"; git push origin HEAD; echo "c"`,
    String.raw`grep -n \' notes.md; git push origin HEAD; echo \'`,
    // PowerShell does not escape with a backslash, so this quote ends after `dir\`.
    String.raw`echo "C:\dir\"; git push origin HEAD; echo "done"`,
    String.raw`echo "C:\dir\"; sh -c "git push origin HEAD"; echo "C:\dir\"`,
    // An emoji is two UTF-16 units, so an index that counts characters blanks a part of the push.
    'echo "🤖🤖🤖🤖🤖🤖🤖🤖 done"; git push origin HEAD',
    // Quotes inside a command substitution pair on their own, so the push stands between two of them.
    'echo "$(echo "q"; git push origin HEAD; echo "z")"',
    'echo "`echo "q"; git push origin HEAD; echo "z"`"',
    'echo "$(echo "a;echo b"; git push origin HEAD; echo "z")"',
  ])("quoted text does not hide the push in %s", (command) => {
    expect(stepsOf(command)).toEqual([{ step: "push", dirs: [], unknown: false }]);
  });

  test("a push that is only an argument of another program still counts", () => {
    expect(stepsOf("ls 'git push'")).toEqual([{ step: "push", dirs: [], unknown: false }]);
  });

  test.each([
    String.raw`echo "first, git push"`,
    String.raw`grep -rn "git push" docs; ls`,
    `echo 'git commit -m "x"'`,
    "echo git push",
    "grep git push notes",
  ])("a push that is only text stays text in %s", (command) => {
    expect(stepsOf(command)).toEqual([]);
  });

  test.each([
    [String.raw`git --no-pager -c credential.helper='!f x' push; echo`, "push", []],
    [String.raw`git -c user.name="A B" commit -m x`, "commit", []],
    [String.raw`git -C "my dir" -c user.name='A B' push`, "push", ["my dir"]],
    [String.raw`git -C "C:\dir\" push`, "push", ["C:\\dir\\"]],
    [String.raw`git -C C:\dir\ push`, "push", ["C:\\dir\\"]],
    [String.raw`git -C it\'s push`, "push", [String.raw`it\'s`]],
    [String.raw`git -C "a\"b" push origin HEAD`, "push", [String.raw`a\"b`]],
  ])("the step after an option value with quotes is read in %s", (command, step, dirs) => {
    expect(stepsOf(command)).toEqual([{ step, dirs, unknown: false }]);
  });

  test.each([
    [String.raw`git -c a=b\' push; echo \' commit`, "push"],
    [String.raw`git -c a=b\" push origin HEAD; echo \" commit`, "push"],
    [String.raw`git -c a=b\' commit -m x; echo \' push`, "commit"],
  ])("an escaped quote in an option value does not hide the step in %s", (command, step) => {
    expect(stepsOf(command)).toContainEqual({ step, dirs: [], unknown: false });
  });

  // Bash writes a quote inside single quotes as '\'' and each of these commands runs its step.
  test.each([
    [String.raw`bash -c 'git -C '\''/r'\'' push origin HEAD'`, "push"],
    [String.raw`bash -c 'git -C '\''/r'\'' commit -m "fix it"'`, "commit"],
    [String.raw`bash -c 'git -c user.name='\''Bot'\'' commit -m "fix it"'`, "commit"],
    [String.raw`bash -c "git -C /r"' push'; echo "done"`, "push"],
    [String.raw`bash -c 'git -C '\''/r'\'' -c user.name="A B" push'`, "push"],
    [String.raw`timeout 60 git -c a="x\"" push origin HEAD; echo \"`, "push"],
    [String.raw`FOO=1 git -C "a\"b" commit -am wip; echo \"`, "commit"],
    [String.raw`timeout 60 git -c a="x\"" push origin "HEAD" "x\""`, "push"],
    [String.raw`timeout 60 git --git-dir=/a\ b push`, "push"],
    [String.raw`bash -c "git -C \"/r\" push"`, "push"],
    [String.raw`bash -c "git -C /a\ b push"`, "push"],
    [String.raw`bash -c "git -C \"/a b\" push"`, "push"],
    [String.raw`bash -c 'git -C '\''/a b'\'' commit -m x'`, "commit"],
    [`timeout 60 "git" -C "" push origin HEAD`, "push"],
    [String.raw`bash -c 'git --git-dir='\''/a b'\'' push'`, "push"],
  ])("a value that can be read in more than one way does not hide the step in %s", (command, step) => {
    expect(stepsOf(command).map((s) => s.step)).toContain(step);
  });

  test.each([
    ['echo "a; git push', 1],
    [String.raw`git -c k='!f push`, 1],
    [String.raw`git push \ `.trim(), 1],
    [String.raw`echo "git push" \ `.trim(), 0],
    ["", 0],
    ["git", 0],
  ])("an unfinished command is read without losing a push in %s", (command, pushes) => {
    expect(stepsOf(command).filter((s) => s.step === "push")).toHaveLength(pushes);
  });

  test.each([
    ['-C "x"', 27],
    ['--x="y"', 27],
    ["--no-pager", 27],
    ["-C -C", 18],
  ])("many %s options do not make the scan backtrack", (option, times) => {
    const start = performance.now();
    expect(stepsOf(`git ${`${option} `.repeat(times)}status`)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2000);
  }, 20_000);

  // The text before each `git` was read again for each one: 100,000 characters took 30 seconds.
  test("many git words do not make the scan read the command again for each", () => {
    const start = performance.now();
    gitSteps("git ".repeat(25_000));
    expect(performance.now() - start).toBeLessThan(10_000);
  }, 60_000);

  // Every escaped quote here could also start a quoted part, which doubled the time for each one.
  test("one long option value does not make the scan backtrack", () => {
    const start = performance.now();
    expect(stepsOf(`git -C ${String.raw`\""x"`.repeat(34)}' status`)).toEqual([]);
    expect(performance.now() - start).toBeLessThan(2000);
  }, 60_000);
});
