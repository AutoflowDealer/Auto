/**
 * SCRUM-1151 step 3, part 5: what leaves the runner after a screen verification run. The verdict, and one
 * archive of the cells' screenshots and summaries that only the audit recipient can open. `private/`, raw
 * reports and anything else in the run folder stay behind.
 *
 * `node scripts/verify/publish.mjs <run folder> <public folder>`
 */
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isRunDirectly } from "../contractSkew/runDirectly.mjs";
import { AuditEvidenceError, encryptAuditArchive, importAuditRecipient, recipientSchema, stopGpgAgent } from "../pilotRoleAuditEvidence.mjs";
import { EXIT } from "./judge.mjs";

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

const cannotRun = (reason) => ({ verdict: "CANNOT_RUN", exitCode: EXIT.CANNOT_RUN, reasons: [reason] });
/** Neither is a pass, so nothing that goes wrong later rewrites it. */
const stands = ({ verdict }) => verdict === "FAIL" || verdict === "CANNOT_RUN";

/** The run's own verdict, or null when it wrote none or was stopped while writing it. */
function readVerdict(out) {
  try {
    return JSON.parse(readFileSync(path.join(out, "verdict.json"), "utf8"));
  } catch {
    return null;
  }
}

/**
 * A FAIL or CANNOT_RUN stands. Any other verdict stands only if nothing but the drive failed (the backend
 * check is one such thing), and a drive that failed cannot have passed.
 */
function settled(verdict, jobStatus, driveOutcome) {
  if (stands(verdict)) return verdict;
  const driveAgrees = driveOutcome === "success" || (driveOutcome === "failure" && verdict.exitCode !== 0);
  if (jobStatus === "success" && driveAgrees) return verdict;
  return { ...verdict, ...cannotRun("the job did not end cleanly, so this run proves nothing") };
}

async function seal({ out, files, destination, recipient, gpgBinary, tarBinary }) {
  const parsed = recipientSchema.safeParse(recipient);
  if (!parsed.success) throw new AuditEvidenceError("RECIPIENT_UNAVAILABLE");
  const work = mkdtempSync(path.join(os.tmpdir(), "verify-seal-"));
  let homeArgument;
  try {
    const publicKey = path.join(work, "recipient.asc");
    writeFileSync(publicKey, parsed.data.publicKey, { mode: 0o600 });
    const imported = await importAuditRecipient({ gpgBinary, keyHome: path.join(work, "keys"), publicKey, fingerprint: parsed.data.fingerprint });
    homeArgument = imported.homeArgument;
    await encryptAuditArchive({ tarBinary, gpgBinary, directory: out, entries: files, destination, ...imported });
  } finally {
    if (homeArgument) stopGpgAgent(gpgBinary, homeArgument);
    rmSync(work, { recursive: true, force: true, maxRetries: 3 });
  }
}

/**
 * @param {{ out: string, publicRoot: string, recipient: unknown, jobStatus: string, driveOutcome: string,
 *   gpgBinary: string, tarBinary: string }} input
 * @returns the published verdict
 */
export async function publishEvidence({ out, publicRoot, recipient, jobStatus, driveOutcome, gpgBinary, tarBinary }) {
  // Must not exist: nothing left by an earlier step may be published with this run.
  mkdirSync(publicRoot);
  const written = readVerdict(out);
  const verdict = written ? settled(written, jobStatus, driveOutcome) : cannotRun("the run wrote no verdict");
  const publish = (value) => writeFileSync(path.join(publicRoot, "verdict.json"), JSON.stringify(value, null, 2));
  publish(verdict);
  const files = evidenceFiles(out);
  if (files.length > 0) {
    try {
      await seal({ out, files, destination: path.join(publicRoot, "evidence.tar.gpg"), recipient, gpgBinary, tarBinary });
    } catch (error) {
      // The upload still runs, so a pass must not stay behind a step that failed.
      if (!stands(verdict)) publish({ ...verdict, ...cannotRun("the evidence could not be sealed") });
      throw error;
    }
  }
  // A drive step that succeeded leaves a verdict; without one the job must not stay green.
  if (!written && driveOutcome === "success") throw new Error("the drive step succeeded but the run wrote no verdict");
  return verdict;
}

function summaryOf(verdict) {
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
    driveOutcome: process.env.VERIFY_DRIVE_OUTCOME ?? "",
    gpgBinary: "/usr/bin/gpg",
    tarBinary: "/usr/bin/tar",
  });
  const summary = summaryOf(verdict);
  process.stdout.write(summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
}
