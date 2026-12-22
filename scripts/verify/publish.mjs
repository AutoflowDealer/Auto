/**
 * SCRUM-1151 step 3, part 5: what leaves the runner after a screen verification run. The verdict, and one
 * archive of the cells' screenshots and summaries that only the audit recipient can open. `private/`, raw
 * reports and anything else in the run folder stay behind.
 *
 * `node scripts/verify/publish.mjs <run folder> <public folder>`
 */
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { isRunDirectly } from "../contractSkew/runDirectly.mjs";
import { gpgArgumentPath, importAuditRecipient } from "../pilotRoleAuditEvidence.mjs";

const EVIDENCE = ["screen.png", "console.json", "network.json"];
const RECIPIENT_FILE = ".github/pilot-role-evidence-recipient.json";

/** The three files of each cell folder, as regular files; nothing is followed and nothing else is taken. */
function evidenceFiles(out) {
  const cells = path.join(out, "cells");
  if (!existsSync(cells)) return [];
  return readdirSync(cells, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => EVIDENCE.map((name) => `cells/${entry.name}/${name}`))
    .filter((file) => lstatSync(path.join(out, file), { throwIfNoEntry: false })?.isFile());
}

/** A verdict written before a later step failed (the backend check is one) proves nothing. */
function settled(verdict, jobStatus) {
  if (jobStatus === "success" || verdict.verdict === "FAIL" || verdict.verdict === "CANNOT_RUN") return verdict;
  return { ...verdict, verdict: "CANNOT_RUN", exitCode: 2, reasons: ["the job did not end cleanly, so this run proves nothing"] };
}

const finished = (child) =>
  new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => (code === 0 ? resolve(undefined) : reject(new Error("the evidence could not be encrypted"))));
  });

async function seal({ out, files, destination, recipient, gpgBinary, tarBinary }) {
  const work = mkdtempSync(path.join(os.tmpdir(), "verify-seal-"));
  let home;
  try {
    const publicKey = path.join(work, "recipient.asc");
    writeFileSync(publicKey, recipient.publicKey, { mode: 0o600 });
    const imported = await importAuditRecipient({ gpgBinary, keyHome: path.join(work, "keys"), publicKey, fingerprint: recipient.fingerprint });
    home = imported.homeArgument;
    const tar = spawn(tarBinary, ["-cf", "-", "-C", out, ...files], { stdio: ["ignore", "pipe", "ignore"], timeout: 120_000 });
    const gpg = spawn(gpgBinary, ["--homedir", home, "--batch", "--no-tty", "--trust-model", "always",
      "--recipient", `${imported.encryptionFingerprint}!`, "--cipher-algo", "AES256",
      "--output", gpgArgumentPath(gpgBinary, destination), "--encrypt"], { stdio: ["pipe", "ignore", "ignore"], timeout: 120_000 });
    try {
      await Promise.all([finished(tar), finished(gpg), pipeline(tar.stdout, gpg.stdin)]);
    } catch (error) {
      tar.kill();
      gpg.kill();
      rmSync(destination, { force: true });
      throw error;
    }
  } finally {
    if (home) {
      const gpgconf = path.join(path.dirname(gpgBinary), process.platform === "win32" ? "gpgconf.exe" : "gpgconf");
      spawnSync(gpgconf, ["--homedir", home, "--kill", "all"], { timeout: 10_000, stdio: "ignore" });
    }
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}

/**
 * @param {{ out: string, publicRoot: string, recipient: { publicKey: string, fingerprint: string },
 *   jobStatus: string, gpgBinary: string, tarBinary: string }} input
 * @returns the published verdict, or null when there was none to publish
 */
export async function publishEvidence({ out, publicRoot, recipient, jobStatus, gpgBinary, tarBinary }) {
  // Must not exist: nothing left by an earlier step may be published with this run.
  mkdirSync(publicRoot);
  const file = path.join(out, "verdict.json");
  if (!existsSync(file)) {
    if (jobStatus === "success") throw new Error("the job succeeded but the run wrote no verdict");
    return null;
  }
  const verdict = settled(JSON.parse(readFileSync(file, "utf8")), jobStatus);
  writeFileSync(path.join(publicRoot, "verdict.json"), JSON.stringify(verdict, null, 2));
  const files = evidenceFiles(out);
  if (files.length > 0) {
    await seal({ out, files, destination: path.join(publicRoot, "evidence.tar.gpg"), recipient, gpgBinary, tarBinary });
  }
  return verdict;
}

function summaryOf(verdict) {
  if (!verdict) return "Screen verification wrote no verdict.\n";
  return [`Screen verification: ${verdict.verdict}`, ...(verdict.reasons ?? []).map((reason) => `- ${reason}`), ""].join("\n");
}

if (isRunDirectly(import.meta.url)) {
  const [out, publicRoot] = process.argv.slice(2);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const verdict = await publishEvidence({
    out,
    publicRoot,
    recipient: JSON.parse(readFileSync(path.join(root, RECIPIENT_FILE), "utf8")),
    jobStatus: process.env.VERIFY_JOB_STATUS ?? "",
    gpgBinary: "/usr/bin/gpg",
    tarBinary: "/usr/bin/tar",
  });
  const summary = summaryOf(verdict);
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
