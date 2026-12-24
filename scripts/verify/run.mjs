/**
 * SCRUM-1151 step 3, part 4: drives the planned cells on the runner-local backend and judges them.
 * One Playwright invocation per role, with the approver seat moved to that role in between.
 *
 * `private/` in the output folder holds raw reports and Playwright's output. It is never for publication.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import path from "node:path";
import { browserEgressLaunchOptions } from "../intelligence/browserEgressLaunch.mjs";
import { judge } from "./judge.mjs";
import { LOCAL_BACKEND, recordFrom } from "./results.mjs";

/** A plan field that becomes part of a file name. */
const SIMPLE_NAME = /^[A-Za-z0-9_-]+$/;
/**
 * Ends inside the workflow step's 15 minutes. A step that is killed writes no verdict, and every finished
 * cell is lost with it. Measured on 2026-12-24: 312 cells take about 9 minutes when all pass, and each
 * failed cell adds up to 15 seconds.
 */
export const BUDGET_MS = 14 * 60_000;
/** After the budget nothing starts, and what still runs is killed this much later. The rest is for the verdict. */
export const KILL_AFTER_MS = 20_000;
const NAMED_FIELDS = ["feature", "role", "language", "viewport", "expect"];

export function mapDigestOf(mapText) {
  return createHash("sha256").update(mapText.replaceAll("\r\n", "\n")).digest("hex");
}

function isLocalBackend(env) {
  return ["CONVEX_SELF_HOSTED_URL", "NEXT_PUBLIC_CONVEX_URL"].every((name) => URL.parse(env[name] ?? "")?.host === LOCAL_BACKEND);
}

function readReport(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/** Why nothing may be driven here, or null. */
function refusal(cells, env) {
  if (!["true", "1"].includes(env.CI ?? "") || !isLocalBackend(env)) return `runs only in CI against ${LOCAL_BACKEND}`;
  let egress;
  try {
    egress = env.BROWSER_EGRESS_REQUIRED === "1" && browserEgressLaunchOptions(env);
  } catch {
    egress = false;
  }
  if (!egress) return "runs only with browser egress containment";
  const simple = (cell) => NAMED_FIELDS.every((field) => SIMPLE_NAME.test(cell?.[field] ?? ""));
  return cells.every(simple) ? null : "the plan names a cell with more than a simple name";
}

const lateReason = (budgetMs) =>
  `the run reached its time budget of ${budgetMs / 60_000} minutes: a role it did not finish may show passed cells as no result`;

/** The approver seat as the role audit's backend check attests it for this role, or null. */
function seatFrom(text, role) {
  try {
    const { orgId, approver } = JSON.parse(text);
    const { membershipId, roleId, roleName } = approver;
    const complete = [orgId, membershipId, roleId].every((value) => typeof value === "string" && value !== "");
    return complete && roleName === role ? { orgId, membershipId, roleId, roleName } : null;
  } catch {
    return null;
  }
}

/** The caller's variables, without any that names where a report goes. */
const childEnv = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith("PLAYWRIGHT_JSON_OUTPUT_")));

/** The Playwright report and exit status of one role, or null when the role could not be driven. */
function driveRole(role, { root, out, env, exec, left }) {
  // What these programs print can come from candidate code (a page, a backend's console, `::` commands):
  // all of it goes to private/, never to the public job log.
  const log = openSync(path.join(out, "private", `${role}.log`), "w");
  try {
    const node = (args, extra = {}, stdio = ["ignore", log, log]) => {
      const rest = left();
      if (rest <= 0) return { status: null };
      return exec(process.execPath, args, { cwd: root, env: { ...childEnv(env), ...extra }, stdio, encoding: "utf8", timeout: rest + KILL_AFTER_MS, killSignal: "SIGKILL" });
    };
    const bootstrap = path.join(root, "scripts/e2ePreviewBootstrap.mjs");
    if (node([bootstrap, "--set-role", "approver", role]).status !== 0) return null;
    const attested = node([bootstrap, "--assert-hunt", "OWNER", role], {}, ["ignore", "pipe", log]);
    writeSync(log, String(attested.stdout ?? ""));
    const seat = attested.status === 0 ? seatFrom(attested.stdout, role) : null;
    if (!seat) return null;
    const report = path.join(out, "private", `${role}.json`);
    const driven = node(
      [path.join(root, "node_modules/@playwright/test/cli.js"), "test", "-c", "playwright.verify.config.ts", "--fail-on-flaky-tests", `--global-timeout=${Math.max(left(), 1)}`],
      {
        VERIFY_PLAN: path.join(out, "plan.json"),
        VERIFY_ROLE: role,
        VERIFY_SEAT: JSON.stringify(seat),
        VERIFY_OUT: out,
        VERIFY_REPORT: report,
        // Set, not left absent: the config fills absent variables from a .env.local, and this one
        // outranks every other setting of where the report goes.
        PLAYWRIGHT_JSON_OUTPUT_FILE: report,
        // Seating needs these; driving a candidate page does not.
        CLERK_SECRET_KEY: "",
        CONVEX_SELF_HOSTED_ADMIN_KEY: "",
      },
    );
    return { role, report: readReport(report), status: driven.status };
  } finally {
    closeSync(log);
  }
}

/**
 * @param {{ plan: any, out: string, root: string, env: Record<string, string | undefined>,
 *   exec?: (command: string, args: string[], options: any) => { status: number | null, stdout?: any },
 *   budgetMs?: number, now?: () => number }} input
 * @returns the verdict, also written to `<out>/verdict.json`
 */
export function runVerify({ plan, out, root, env, exec = spawnSync, budgetMs = BUDGET_MS, now = Date.now }) {
  const end = now() + budgetMs;
  const left = () => end - now();
  // Nothing from an earlier run may be read back, or published with this one.
  if (existsSync(out) && readdirSync(out).length) throw new Error("the output folder is not empty");
  mkdirSync(path.join(out, "private"), { recursive: true });
  writeFileSync(path.join(out, "plan.json"), JSON.stringify(plan, null, 2));
  const cells = Array.isArray(plan?.cells) ? plan.cells : [];
  const refused = refusal(cells, env);
  const roles = refused ? [] : [...new Set(cells.map((cell) => cell.role))];
  const reports = roles.map((role) => (left() > 0 ? driveRole(role, { root, out, env, exec, left }) : null)).filter(Boolean);
  const late = roles.length > 0 && left() <= 0;
  const record = recordFrom({
    cells,
    reports,
    // What was built and driven, as the caller states it. The plan's own head is never copied here.
    head: env.VERIFY_TESTED_SHA ?? "",
    mapDigest: mapDigestOf(readFileSync(path.join(root, "regression/feature-map.json"), "utf8")),
  });
  const judged = judge(plan, record);
  const verdict = {
    ...judged,
    reasons: refused ? [refused] : [...judged.reasons, ...(late && judged.exitCode ? [lateReason(budgetMs)] : [])],
    ...(refused ? { verdict: "CANNOT_RUN", exitCode: 2 } : {}),
    testedSha: env.VERIFY_TESTED_SHA ?? null,
    controllerSha: env.GITHUB_SHA ?? null,
    executed: record.cells.filter((cell) => cell.status !== "skipped").length,
    cells: record.cells,
    notExercised: plan?.notExercised ?? [],
  };
  writeFileSync(path.join(out, "verdict.json"), JSON.stringify(verdict, null, 2));
  return verdict;
}
