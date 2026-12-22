/**
 * What leaves the runner: the verdict, and one archive only the audit recipient can open. Uses a real,
 * disposable GPG key, as the role audit's tests do.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { gpgArgumentPath } from "../pilotRoleAuditEvidence.mjs";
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
  const gpgconf = windows ? path.join(path.dirname(gpg), "gpgconf.exe") : "gpgconf";
  spawnSync(gpgconf, ["--homedir", gpgArgumentPath(gpg, keyHome), "--kill", "all"], { timeout: 10_000, stdio: "ignore" });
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
  write("cells/deals-list-OWNER/screen.png", "png");
  write("cells/deals-list-OWNER/console.json", "{}");
  write("cells/deals-list-OWNER/network.json", "[]");
  write("cells/deals-list-OWNER/trace.zip", "never");
  write("cells/stray.txt", "never");
  if (verdict) write("verdict.json", JSON.stringify(verdict));
  return { out, publicRoot: path.join(root, `public${runs}`) };
}

const passed = { verdict: "PASS", exitCode: 0, reasons: [] as string[] };
const publish = (paths: { out: string; publicRoot: string }, extra: Partial<Parameters<typeof publishEvidence>[0]> = {}) =>
  publishEvidence({ ...paths, recipient, jobStatus: "success", gpgBinary: gpg, tarBinary: tar, ...extra });
const published = (publicRoot: string) => JSON.parse(readFileSync(path.join(publicRoot, "verdict.json"), "utf8"));

describe("publishing a run", () => {
  test("publishes the verdict and an archive of the cells' three files only", async () => {
    const paths = output(passed);
    await publish(paths);
    expect(readdirSync(paths.publicRoot).toSorted(byName)).toEqual(["evidence.tar.gpg", "verdict.json"]);
    expect(published(paths.publicRoot)).toEqual(passed);
    const opened = path.join(root, `opened${runs}.tar`);
    runGpg(["--output", opened, "--decrypt", path.join(paths.publicRoot, "evidence.tar.gpg")]);
    const names = execFileSync(tar, ["-tf", opened], { encoding: "utf8" }).split(/\r?\n/).filter(Boolean);
    expect(names.toSorted(byName)).toEqual([
      "cells/deals-list-OWNER/console.json",
      "cells/deals-list-OWNER/network.json",
      "cells/deals-list-OWNER/screen.png",
    ]);
  }, 120_000);

  test.each(["PASS", "NOT_PROVEN", "NOT_APPLICABLE"])("does not leave %s standing when a later step failed", async (verdict) => {
    const paths = output({ ...passed, verdict });
    await publish(paths, { jobStatus: "failure" });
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

  test("publishes nothing for a run that wrote no verdict, unless the job claims success", async () => {
    const broken = output(null);
    await publish(broken, { jobStatus: "failure" });
    expect(existsSync(path.join(broken.publicRoot, "evidence.tar.gpg"))).toBe(false);
    await expect(publish(output(null))).rejects.toThrow("no verdict");
  });

  test("leaves the verdict and no archive when it cannot encrypt", async () => {
    const paths = output(passed);
    await expect(publish(paths, { recipient: { ...recipient, fingerprint: "0".repeat(40) } })).rejects.toThrow();
    expect(readdirSync(paths.publicRoot)).toEqual(["verdict.json"]);
  }, 120_000);
});
