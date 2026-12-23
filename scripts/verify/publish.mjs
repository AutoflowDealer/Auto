/**
 * SCRUM-1151 step 3, part 5: what leaves the runner after a screen verification run. The verdict, and one
 * archive of the cells' screenshots and summaries that only the audit recipient can open. `private/`, raw
 * reports and anything else in the run folder stay behind.
 *
 * `node scripts/verify/publish.mjs <run folder> <public folder>`
 */
import { appendFileSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { isRunDirectly } from "../contractSkew/runDirectly.mjs";
import { AuditEvidenceError, encryptAuditArchive, importAuditRecipient, recipientSchema, stopGpgAgent } from "../pilotRoleAuditEvidence.mjs";
import { EXIT } from "./judge.mjs";
import { cellFolder } from "./results.mjs";

const EVIDENCE = ["screen.png", "console.json", "network.json"];
// Room for every mapped cell, and no more: the reasons are printed in a public log.
const MAX_REASONS = 5000;
const MAX_REASON_LENGTH = 1000;
const PR_NUMBER = /^[1-9][0-9]*$/;
const COMMIT = /^[0-9a-f]{40}$/;
const RECIPIENT_FILE = ".github/pilot-role-evidence-recipient.json";

const entryAt = (file) => lstatSync(file, { throwIfNoEntry: false });

/** The three files of each cell folder, as regular files; nothing is followed and nothing else is taken. */
function evidenceFiles(out) {
  const cells = path.join(out, "cells");
  if (!entryAt(cells)?.isDirectory()) return [];
  return readdirSync(cells, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => EVIDENCE.map((name) => `cells/${entry.name}/${name}`))
    .filter((file) => entryAt(path.join(out, file))?.isFile());
}

/** Whether every cell the verdict lists has its three files among those to be sealed. */
function fullyEvidenced({ cells }, files) {
  const found = new Set(files);
  return Array.isArray(cells) && cells.length > 0 &&
    cells.every((cell) => cell !== null && EVIDENCE.every((name) => found.has(`cells/${cellFolder(cell)}/${name}`)));
}

/** Whether a pass agrees with itself: no reason, and every listed cell required, executed and passed at once. */
function consistentPass({ reasons, required, executed, cells }) {
  return reasons.length === 0 && required === cells.length && executed === cells.length &&
    cells.every((cell) => cell.status === "passed" && cell.attempts === 1);
}

const cannotRun = (reason) => ({ verdict: "CANNOT_RUN", exitCode: EXIT.CANNOT_RUN, reasons: [reason] });
/** Neither is a pass, so nothing that goes wrong later rewrites it. */
const stands = ({ verdict }) => verdict === "FAIL" || verdict === "CANNOT_RUN";

/** The verdict file as written, or null when there is none or the run was stopped while writing it. */
function readVerdict(out) {
  const file = path.join(out, "verdict.json");
  try {
    return entryAt(file)?.isFile() ? JSON.parse(readFileSync(file, "utf8")) : null;
  } catch {
    return null;
  }
}

/** A verdict of the judge's, with the exit code that belongs to it and a bounded list of reasons. */
function wellFormed(value) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const { verdict, exitCode, reasons } = value;
  return typeof verdict === "string" && Object.hasOwn(EXIT, verdict) && exitCode === EXIT[verdict] &&
    Array.isArray(reasons) && reasons.length <= MAX_REASONS &&
    reasons.every((reason) => typeof reason === "string" && reason.length <= MAX_REASON_LENGTH);
}

/**
 * A FAIL or CANNOT_RUN stands. Any other verdict stands only if nothing but the drive failed (the backend
 * check is one such thing) and the drive step ended as the verdict says: success for a pass, failure for
 * anything else.
 */
function settled(verdict, jobStatus, driveOutcome) {
  if (stands(verdict)) return verdict;
  const driveAgrees = driveOutcome === (verdict.exitCode === 0 ? "success" : "failure");
  if (jobStatus === "success" && driveAgrees) return verdict;
  return { ...verdict, ...cannotRun("the job did not end cleanly, so this run proves nothing") };
}

/** The verdict to publish, before its evidence is looked at. */
function judged(written, testedSha, jobStatus, driveOutcome) {
  if (written === null) return cannotRun("the run wrote no verdict");
  if (!wellFormed(written)) return cannotRun("the run's verdict is not in the expected form");
  if ((written.testedSha ?? testedSha) !== testedSha) return cannotRun("the run's verdict names another tested commit");
  return settled(written, jobStatus, driveOutcome);
}

/** Which run this is, as the workflow states it. Nothing in the run folder is asked. */
function identityFrom({ prNumber, prHead, testedSha }) {
  if (!PR_NUMBER.test(prNumber ?? "") || ![prHead, testedSha].every((sha) => COMMIT.test(sha ?? ""))) {
    throw new Error("the run's identity from the workflow is missing or malformed");
  }
  return { prNumber: Number(prNumber), prHead, testedSha };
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
 * @param {{ out: string, publicRoot: string, identity: { prNumber?: string, prHead?: string, testedSha?: string },
 *   recipient: unknown, jobStatus: string, driveOutcome: string, gpgBinary: string, tarBinary: string }} input
 * @returns the published verdict
 */
export async function publishEvidence({ out, publicRoot, identity, recipient, jobStatus, driveOutcome, gpgBinary, tarBinary }) {
  const run = identityFrom(identity);
  // Must not exist: nothing left by an earlier step may be published with this run.
  mkdirSync(publicRoot);
  let verdict = judged(readVerdict(out), run.testedSha, jobStatus, driveOutcome);
  try {
    const files = evidenceFiles(out);
    if (verdict.verdict === "PASS" && !fullyEvidenced(verdict, files)) {
      verdict = { ...verdict, ...cannotRun("the run's evidence is incomplete") };
    } else if (verdict.verdict === "PASS" && !consistentPass(verdict)) {
      verdict = { ...verdict, ...cannotRun("the run's verdict contradicts its own cells") };
    }
    if (files.length > 0) {
      await seal({ out, files, destination: path.join(publicRoot, "evidence.tar.gpg"), recipient, gpgBinary, tarBinary });
    }
  } catch (error) {
    if (!stands(verdict)) verdict = { ...verdict, ...cannotRun("the evidence could not be sealed") };
    throw error;
  } finally {
    // Written last: the upload runs even after a failed step, so nothing above may leave a pass behind.
    writeFileSync(path.join(publicRoot, "verdict.json"), JSON.stringify({ ...verdict, ...run }, null, 2));
  }
  // A drive step that succeeded lets the job stay green, which only a pass may.
  if (jobStatus === "success" && driveOutcome === "success" && verdict.exitCode !== 0) {
    throw new Error(`the drive step succeeded but the published verdict is not a pass: ${verdict.reasons.join("; ")}`);
  }
  return { ...verdict, ...run };
}

function summaryOf(verdict) {
  return [`Screen verification: ${verdict.verdict}`, ...verdict.reasons.map((reason) => `- ${reason}`), ""].join("\n");
}

if (isRunDirectly(import.meta.url)) {
  const [out, publicRoot] = process.argv.slice(2);
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  const verdict = await publishEvidence({
    out,
    publicRoot,
    identity: {
      prNumber: process.env.VERIFY_PR_NUMBER,
      prHead: process.env.VERIFY_PR_HEAD,
      testedSha: process.env.VERIFY_TESTED_SHA,
    },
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
