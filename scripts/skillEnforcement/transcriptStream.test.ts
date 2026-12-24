// @vitest-environment node
/**
 * The hook reads the session transcript in parts (SCRUM-1239). A transcript
 * longer than the longest string Node can hold must still prove its skills, and
 * a transcript that cannot be read to its end proves none.
 */
import { constants } from "node:buffer";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { invokedSkills } from "./policy.mjs";
import { run } from "./skillGate.mjs";
import { transcript } from "./skillTranscriptFixtures";

/**
 * The real functions, plus a list of whole-file reads, a way to fail a read after some succeed, and full reads of
 * filler text served before the file's own bytes, so no test writes 512 MB to disk. `lineEnd` ends each of them.
 */
const reads = vi.hoisted(() => ({ whole: [] as string[], failAfter: null as number | null, filler: 0, lineEnd: "\n", served: 0 }));
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  const readFileSync = (...args: Parameters<typeof actual.readFileSync>) => {
    reads.whole.push(String(args[0]));
    return actual.readFileSync(...args);
  };
  const readSync = (...args: [number, NodeJS.ArrayBufferView]) => {
    if (reads.failAfter !== null && reads.failAfter-- <= 0) throw Object.assign(new Error("EIO"), { code: "EIO" });
    if (reads.filler > 0) {
      reads.filler -= 1;
      const part = Buffer.from(args[1].buffer, args[1].byteOffset, args[1].byteLength);
      part.fill("x");
      part.write(reads.filler === 0 ? "\n" : reads.lineEnd, part.length - 1);
      reads.served += part.length;
      return part.length;
    }
    return actual.readSync(...args);
  };
  const mocked = { readFileSync, readSync };
  return { ...actual, ...mocked, default: { ...actual, ...mocked } };
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "stream-"));
});
afterEach(() => {
  reads.whole = [];
  Object.assign(reads, { failAfter: null, filler: 0, lineEnd: "\n", served: 0 });
  rmSync(dir, { recursive: true, force: true });
});

const proof = transcript("tdd", "blast-radius");
const written = (text: string) => {
  const file = path.join(dir, "session.jsonl");
  writeFileSync(file, text);
  return file;
};
type Reader = (file: string) => string | Iterable<string>;
// With no git the changed files are unknown, so a commit needs the money skills.
const hook = (file: string, readTranscript?: Reader, command = "git commit -m x") =>
  run(JSON.stringify({ tool_name: "Bash", tool_input: { command }, cwd: dir, transcript_path: file }), readTranscript, null);

describe("the hook reads the transcript in parts", () => {
  test("a transcript longer than the longest string Node can hold still proves its skills", () => {
    // The filler is not JSON, so no time goes into parsing it.
    reads.filler = Math.ceil(constants.MAX_STRING_LENGTH / 2 ** 20) + 1;
    expect(hook(written(`${proof}\n`))).toBe("");
    expect(reads.served).toBeGreaterThan(constants.MAX_STRING_LENGTH);
  }, 60_000);

  test("a line that spans many reads is scanned once, not again for each read", () => {
    Object.assign(reads, { filler: 8, lineEnd: "x" });
    const file = written(`${proof}\n`);
    const split = vi.spyOn(String.prototype, "split");
    const answer = hook(file);
    const scanned = split.mock.contexts.reduce((sum: number, text) => sum + String(text).length, 0);
    split.mockRestore();
    expect(answer).toBe("");
    expect(scanned).toBeGreaterThanOrEqual(reads.served);
    expect(scanned).toBeLessThan(reads.served * 1.5);
  });

  test("the default reader never reads the file whole", () => {
    const file = written(`${proof}\n`);
    expect(hook(file)).toBe("");
    expect(reads.whole).not.toContain(file);
  });

  test("a step that needs no skill does not read the transcript", () => {
    const reader = vi.fn(() => "");
    expect(hook("unused.jsonl", reader, "git status")).toBe("");
    expect(reader).not.toHaveBeenCalled();
  });
});

describe("a transcript that cannot be read is no proof", () => {
  test.each([
    ["a missing file", () => path.join(dir, "gone.jsonl")],
    ["a directory", () => dir],
    ["no path", () => undefined as unknown as string],
  ])("%s refuses and does not crash", (_label, file) => {
    expect(hook(file())).toContain("tdd");
  });

  test("a read error after the proof was read refuses", () => {
    const file = written(`${proof}\n`);
    reads.failAfter = 1;
    expect(hook(file)).toContain("tdd");
  });

  test("lines that fail after the proof refuse", () => {
    function* broken() {
      yield* proof.split("\n");
      throw new Error("read failed");
    }
    expect(hook("broken.jsonl", broken)).toContain("tdd");
  });

  test("an error while a record is judged refuses and goes to stderr", () => {
    // A skill name that cannot be turned into a string makes the record collector throw.
    const line = JSON.stringify({ type: "assistant", message: { role: "assistant", content: [{ type: "tool_use", id: "t", name: "Skill", input: { skill: { toString: 1 } } }] } });
    const stderr = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(hook("odd.jsonl", () => line)).toContain("tdd");
    expect(stderr).toHaveBeenCalledWith(expect.any(String), expect.any(TypeError));
    stderr.mockRestore();
  });
});

describe("invokedSkills over lines", () => {
  const skills = (lines: string | Iterable<string>) => [...invokedSkills(lines, { configDir: "" })].sort((a, b) => String(a).localeCompare(String(b)));

  test.each([
    ["LF", proof],
    ["CRLF", proof.replaceAll("\n", "\r\n")],
  ])("a %s string and an iterable of its lines give the same skills", (_label, text) => {
    function* lines() {
      yield* text.split("\n");
    }
    expect(skills(text)).toEqual(["blast-radius", "tdd"]);
    expect(skills(lines())).toEqual(["blast-radius", "tdd"]);
  });
});
