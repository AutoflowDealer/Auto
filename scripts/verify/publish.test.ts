/**
 * What leaves the runner: the verdict, and one archive only the audit recipient can open. Uses a real,
 * disposable GPG key, as the role audit's tests do.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { encryptAuditArchive, gpgArgumentPath, stopGpgAgent } from "../pilotRoleAuditEvidence.mjs";
import { publishEvidence } from "./publish.mjs";

const windows = process.platform === "win32";
const gpg = windows ? "C:/Program Files/Git/usr/bin/gpg.exe" : "/usr/bin/gpg";
const tar = windows ? "C:/Windows/System32/tar.exe" : "/usr/bin/tar";
const root = mkdtempSync(path.join(os.tmpdir(), "verify-publish-"));
let keyHome = path.join(root, "keys");
let recipient: { publicKey: string; fingerprint: string };

function runGpg(args: string[]): string {
  return execFileSync(gpg, ["--homedir", gpgArgumentPath(gpg, keyHome), "--batch", "--yes", "--no-tty", "--pinentry-mode", "loopback",
    "--passphrase", "SYNTHETIC-TEST-ONLY", ...args.map((arg) => (path.isAbsolute(arg) ? gpgArgumentPath(gpg, arg) : arg))],
  { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "pipe"] });
}

beforeAll(() => {
  mkdirSync(keyHome, { mode: 0o700 });
  if (windows) {
    // MSYS sockets have a short path limit: the same directory by its short name.
    const powershell = path.join(process.env.SystemRoot ?? "C:/Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
    keyHome = execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-Command",
      "(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:VERIFY_KEY_HOME).ShortPath"],
    { env: { ...process.env, VERIFY_KEY_HOME: keyHome }, encoding: "utf8" }).trim();
  }
  runGpg(["--quick-generate-key", "Synthetic verify evidence TEST ONLY", "rsa3072", "cert", "1d"]);
  const fingerprint = runGpg(["--with-colons", "--list-keys"]).split(/\r?\n/).find((line) => line.startsWith("fpr:"))?.split(":")[9] ?? "";
  runGpg(["--quick-add-key", fingerprint, "rsa3072", "encr", "1d"]);
  runGpg(["--armor", "--output", path.join(root, "public.asc"), "--export", fingerprint]);
  recipient = { publicKey: readFileSync(path.join(root, "public.asc"), "utf8"), fingerprint };
}, 180_000);

afterAll(() => {
  stopGpgAgent(gpg, gpgArgumentPath(gpg, keyHome));
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
});

const byName = (a: string, b: string) => a.localeCompare(b);
let runs = 0;
function output(verdict: object | null) {
  runs += 1;
  const out = path.join(root, `run${runs}`);
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
    writeFileSync(path.join(out, file), text);
  };
  write("private/OWNER.json", "raw report");
  write("plan.json", "{}");
  write(`${folder}/screen.png`, "png");
  write(`${folder}/console.json`, "{}");
  write(`${folder}/network.json`, "[]");
  write(`${folder}/trace.zip`, "never");
  write("cells/stray.txt", "never");
  if (verdict) write("verdict.json", JSON.stringify(verdict));
  return { out, publicRoot: path.join(root, `public${runs}`) };
}

const cell = { feature: "deals", role: "OWNER", language: "en", viewport: "desktop", expect: "ready", status: "passed", attempts: 1 };
const folder = "cells/deals-OWNER-en-desktop-ready";
const passed = { verdict: "PASS", exitCode: 0, reasons: [] as string[], required: 1, executed: 1, cells: [cell] };
const identity = { prNumber: "1095", prHead: "a".repeat(40), testedSha: "b".repeat(40) };
const publish = (paths: { out: string; publicRoot: string }, extra: Partial<Parameters<typeof publishEvidence>[0]> = {}) =>
  publishEvidence({ ...paths, identity, recipient, jobStatus: "success", driveOutcome: "success", gpgBinary: gpg, tarBinary: tar, ...extra });
/** Every published verdict carries the workflow's identity; the rest of it is returned. */
const published = (publicRoot: string) => {
  const { prNumber, prHead, testedSha, ...verdict } = JSON.parse(readFileSync(path.join(publicRoot, "verdict.json"), "utf8"));
  expect({ prNumber, prHead, testedSha }).toEqual({ ...identity, prNumber: 1095 });
  return verdict;
};

describe("publishing a run", () => {
  test("publishes the verdict and an archive of the cells' three files only", async () => {
    const paths = output(passed);
    await publish(paths);
    expect(readdirSync(paths.publicRoot).toSorted(byName)).toEqual(["evidence.tar.gpg", "verdict.json"]);
    expect(published(paths.publicRoot)).toEqual(passed);
    const opened = path.join(root, `opened${runs}.tar`);
    runGpg(["--output", opened, "--decrypt", path.join(paths.publicRoot, "evidence.tar.gpg")]);
    const names = execFileSync(tar, ["-tf", opened], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    expect(names.toSorted(byName)).toEqual([`${folder}/console.json`, `${folder}/network.json`, `${folder}/screen.png`]);
  }, 120_000);

  test.each([
    { verdict: "PASS", exitCode: 0, driveOutcome: "success" },
    { verdict: "NOT_PROVEN", exitCode: 4, driveOutcome: "failure" },
    { verdict: "NOT_APPLICABLE", exitCode: 0, driveOutcome: "success" },
  ])("does not leave $verdict standing when a later step failed", async ({ driveOutcome, ...reported }) => {
    const paths = output({ ...passed, ...reported });
    await publish(paths, { jobStatus: "failure", driveOutcome });
    expect(published(paths.publicRoot)).toMatchObject({
      verdict: "CANNOT_RUN",
      exitCode: 2,
      reasons: ["the job did not end cleanly, so this run proves nothing"],
    });
  }, 120_000);

  test("keeps a failure a failure", async () => {
    const failed = { verdict: "FAIL", exitCode: 1, reasons: ["a cell failed"] };
    const paths = output(failed);
    await publish(paths, { jobStatus: "failure" });
    expect(published(paths.publicRoot)).toEqual(failed);
  }, 120_000);

  test.each([
    { verdict: "NOT_PROVEN", exitCode: 4, reasons: ["a changed page is only pending"] },
    { verdict: "CANNOT_RUN", exitCode: 2, reasons: ["a required cell has no result"] },
  ])("publishes the $verdict the drive reported, though its step failed", async (reported) => {
    const paths = output(reported);
    await publish(paths, { driveOutcome: "failure" });
    expect(published(paths.publicRoot)).toEqual(reported);
  }, 120_000);

  test.each(["failure", "skipped", ""])("does not publish a PASS when the drive step ended %j", async (driveOutcome) => {
    const paths = output(passed);
    await publish(paths, { driveOutcome });
    expect(published(paths.publicRoot)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2 });
  }, 120_000);

  const noVerdict = { verdict: "CANNOT_RUN", exitCode: 2, reasons: ["the run wrote no verdict"] };

  test.each(["failure", "skipped"])("publishes CANNOT_RUN for a run that wrote no verdict, the drive step %s", async (driveOutcome) => {
    const paths = output(null);
    await publish(paths, { jobStatus: "failure", driveOutcome });
    expect(published(paths.publicRoot)).toEqual(noVerdict);
  }, 120_000);

  test("publishes CANNOT_RUN for a verdict cut off in the middle", async () => {
    const paths = output(null);
    writeFileSync(path.join(paths.out, "verdict.json"), '{"verdict":"PA');
    await publish(paths, { driveOutcome: "failure" });
    expect(published(paths.publicRoot)).toEqual(noVerdict);
  }, 120_000);

  test("fails, after publishing CANNOT_RUN, when the drive step succeeded without a verdict", async () => {
    const paths = output(null);
    await expect(publish(paths)).rejects.toThrow("no verdict");
    expect(published(paths.publicRoot)).toEqual(noVerdict);
  }, 120_000);

  const malformed = { verdict: "CANNOT_RUN", exitCode: 2, reasons: ["the run's verdict is not in the expected form"] };

  test.each([
    ["a list", [passed]],
    ["a text", "PASS"],
    ["a verdict the judge does not have", { ...passed, verdict: "PASSED" }],
    ["a verdict that is not a text", { ...passed, verdict: ["PASS"] }],
    ["no exit code", { verdict: "PASS", reasons: [], cells: [cell] }],
    ["another verdict's exit code", { ...passed, exitCode: 1 }],
    ["reasons that are not a list", { ...passed, reasons: "none" }],
    ["a reason that is not a text", { ...passed, reasons: [{}] }],
    ["too many reasons", { ...passed, reasons: Array.from({ length: 5001 }, () => "x") }],
    ["a reason too long", { ...passed, reasons: ["x".repeat(1001)] }],
  ])("publishes CANNOT_RUN for %s in place of a verdict", async (_name, written) => {
    const paths = output(written);
    // Nothing here looks at the archive.
    rmSync(path.join(paths.out, "cells"), { recursive: true });
    await publish(paths, { driveOutcome: "failure" });
    expect(published(paths.publicRoot)).toEqual(malformed);
  }, 120_000);

  test.each([
    ["no pull request number", { prNumber: "" }],
    ["a pull request number of zero", { prNumber: "0" }],
    ["a pull request number that is not whole", { prNumber: "1.5" }],
    ["no head", { prHead: undefined }],
    ["a short head", { prHead: "abc1234" }],
    ["an upper case tested commit", { testedSha: "B".repeat(40) }],
    ["a tested commit with a line after it", { testedSha: `${"b".repeat(40)}\n` }],
  ])("publishes nothing with %s from the workflow", async (_name, wrong) => {
    const paths = output(passed);
    await expect(publish(paths, { identity: { ...identity, ...wrong } })).rejects.toThrow("identity");
    expect(existsSync(paths.publicRoot)).toBe(false);
  }, 120_000);

  test("keeps a verdict that names the tested commit of the workflow", async () => {
    const paths = output({ ...passed, testedSha: identity.testedSha });
    await publish(paths);
    expect(published(paths.publicRoot)).toEqual(passed);
  }, 120_000);

  test.each([
    { ...passed, testedSha: "c".repeat(40) },
    { verdict: "FAIL", exitCode: 1, reasons: ["a cell failed"], testedSha: "c".repeat(40) },
  ])("publishes CANNOT_RUN for a $verdict that names another tested commit", async (written) => {
    const paths = output(written);
    await publish(paths, { driveOutcome: "failure" });
    expect(published(paths.publicRoot)).toMatchObject({
      verdict: "CANNOT_RUN",
      exitCode: 2,
      reasons: ["the run's verdict names another tested commit"],
    });
  }, 120_000);

  test("keeps a FAIL, and fails the step, when the drive step says it succeeded", async () => {
    const failed = { verdict: "FAIL", exitCode: 1, reasons: ["a cell failed"] };
    const paths = output(failed);
    await expect(publish(paths)).rejects.toThrow("is not a pass");
    expect(published(paths.publicRoot)).toEqual(failed);
  }, 120_000);

  test("does not publish NOT_PROVEN from a drive step that succeeded", async () => {
    const paths = output({ verdict: "NOT_PROVEN", exitCode: 4, reasons: ["a changed page is only pending"] });
    await expect(publish(paths)).rejects.toThrow("is not a pass");
    expect(published(paths.publicRoot)).toMatchObject({ verdict: "CANNOT_RUN", exitCode: 2 });
  }, 120_000);

  const unevidenced = { verdict: "CANNOT_RUN", exitCode: 2, reasons: ["the run's evidence is incomplete"] };

  test.each([
    ["no cells folder", (out: string) => rmSync(path.join(out, "cells"), { recursive: true })],
    ["a file in place of the cells folder", (out: string) => {
      rmSync(path.join(out, "cells"), { recursive: true });
      writeFileSync(path.join(out, "cells"), "not a folder");
    }],
    ["a link in place of the cells folder", (out: string) => {
      renameSync(path.join(out, "cells"), path.join(out, "elsewhere"));
      symlinkSync(path.join(out, "elsewhere"), path.join(out, "cells"), "junction");
    }],
    ["a missing screenshot", (out: string) => rmSync(path.join(out, folder, "screen.png"))],
    ["a second cell without files", (out: string) =>
      writeFileSync(path.join(out, "verdict.json"), JSON.stringify({ ...passed, cells: [cell, { ...cell, language: "ar" }] }))],
    ["no cell listed", (out: string) => writeFileSync(path.join(out, "verdict.json"), JSON.stringify({ ...passed, cells: [] }))],
    ["no list of cells", (out: string) => writeFileSync(path.join(out, "verdict.json"), JSON.stringify({ ...passed, cells: undefined }))],
  ])("does not publish a PASS with %s", async (_name, damage) => {
    const paths = output(passed);
    damage(paths.out);
    await expect(publish(paths)).rejects.toThrow("is not a pass");
    expect(published(paths.publicRoot)).toMatchObject(unevidenced);
  }, 120_000);

  test.each([
    ["a failed cell", { cells: [{ ...cell, status: "failed" }] }],
    ["a cell that passed only on retry", { cells: [{ ...cell, attempts: 2 }] }],
    ["more cells required than listed", { required: 2 }],
    ["fewer cells executed than listed", { executed: 0 }],
    ["no counts", { required: undefined, executed: undefined }],
    ["a reason", { reasons: ["a cell failed"] }],
  ])("does not publish a PASS that states %s", async (_name, contradiction) => {
    const paths = output({ ...passed, ...contradiction });
    await expect(publish(paths)).rejects.toThrow("is not a pass");
    expect(published(paths.publicRoot)).toMatchObject({
      verdict: "CANNOT_RUN",
      exitCode: 2,
      reasons: ["the run's verdict contradicts its own cells"],
    });
  }, 120_000);

  // Windows refuses a file link without elevation; the publisher runs on Linux, and so does CI.
  test.skipIf(windows)("does not read a verdict through a link", async () => {
    const paths = output(passed);
    renameSync(path.join(paths.out, "verdict.json"), path.join(paths.out, "elsewhere.json"));
    symlinkSync(path.join(paths.out, "elsewhere.json"), path.join(paths.out, "verdict.json"));
    await publish(paths, { driveOutcome: "failure" });
    expect(published(paths.publicRoot)).toEqual(noVerdict);
  }, 120_000);

  test("refuses an empty archive from a GPG that reports success, and removes it", async () => {
    const paths = output(passed);
    const destination = path.join(paths.out, "empty.tar.gpg");
    writeFileSync(destination, "");
    const silentGpg = windows ? "C:/Program Files/Git/usr/bin/true.exe" : "/usr/bin/true";
    await expect(encryptAuditArchive({ tarBinary: tar, gpgBinary: silentGpg, directory: paths.out, entries: ["plan.json"],
      destination, homeArgument: root, encryptionFingerprint: recipient.fingerprint })).rejects.toThrow("ENCRYPTION_FAILED");
    expect(existsSync(destination)).toBe(false);
  }, 120_000);

  test("refuses a recipient the role audit would refuse", async () => {
    const paths = output(passed);
    const widened = { ...recipient, note: "unexpected" };
    await expect(publish(paths, { recipient: widened })).rejects.toThrow("RECIPIENT_UNAVAILABLE");
    expect(readdirSync(paths.publicRoot)).toEqual(["verdict.json"]);
  }, 120_000);

  test("reports a failed archive step as the role audit does, and leaves no archive", async () => {
    const paths = output(passed);
    await expect(publish(paths, { tarBinary: path.join(root, "no-such-tar") })).rejects.toThrow("ENCRYPTION_FAILED");
    expect(readdirSync(paths.publicRoot)).toEqual(["verdict.json"]);
  }, 120_000);

  const unsealed = { verdict: "CANNOT_RUN", exitCode: 2, reasons: ["the evidence could not be sealed"] };

  test("does not leave a PASS published when it cannot encrypt, and publishes no archive", async () => {
    const paths = output(passed);
    await expect(publish(paths, { recipient: { ...recipient, fingerprint: "0".repeat(40) } })).rejects.toThrow();
    expect(readdirSync(paths.publicRoot)).toEqual(["verdict.json"]);
    expect(published(paths.publicRoot)).toMatchObject(unsealed);
  }, 120_000);

  test("keeps a FAIL when it cannot encrypt", async () => {
    const failed = { verdict: "FAIL", exitCode: 1, reasons: ["a cell failed"] };
    const paths = output(failed);
    await expect(publish(paths, { driveOutcome: "failure", tarBinary: path.join(root, "no-such-tar") })).rejects.toThrow();
    expect(published(paths.publicRoot)).toEqual(failed);
  }, 120_000);
});
