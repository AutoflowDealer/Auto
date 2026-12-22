/**
 * SCRUM-1151 step 3, part 4: drives the planned cells on the runner-local backend and judges them.
 * One Playwright invocation per role, with the approver seat moved to that role in between.
 *
 * `private/` in the output folder holds raw reports. It is never for publication.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { judge } from "./judge.mjs";
import { recordFrom } from "./results.mjs";

const LOCAL_BACKEND = "127.0.0.1:3210";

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

/** The Playwright report of one role, or null when the role could not be driven. */
function driveRole(role, { root, out, env, exec }) {
  const node = (args, extra = {}) =>
    exec(process.execPath, args, { cwd: root, env: { ...env, ...extra }, stdio: "inherit" }).status;
  if (node([path.join(root, "scripts/e2ePreviewBootstrap.mjs"), "--set-role", "approver", role]) !== 0) return null;
  const report = path.join(out, "private", `${role}.json`);
  rmSync(report, { force: true });
  // The exit status is not read: the report says what happened to each cell.
  node([path.join(root, "node_modules/@playwright/test/cli.js"), "test", "-c", "playwright.verify.config.ts", "--fail-on-flaky-tests"], {
    VERIFY_PLAN: path.join(out, "plan.json"),
    VERIFY_ROLE: role,
    VERIFY_OUT: out,
    VERIFY_REPORT: report,
    // Seating needs these; driving a candidate page does not.
    CLERK_SECRET_KEY: "",
    CONVEX_SELF_HOSTED_ADMIN_KEY: "",
  });
  return readReport(report);
}

/**
 * @param {{ plan: any, out: string, root: string, env: Record<string, string | undefined>,
 *   exec?: (command: string, args: string[], options: any) => { status: number | null } }} input
 * @returns the verdict, also written to `<out>/verdict.json`
 */
export function runVerify({ plan, out, root, env, exec = spawnSync }) {
  mkdirSync(path.join(out, "private"), { recursive: true });
  writeFileSync(path.join(out, "plan.json"), JSON.stringify(plan, null, 2));
  const cells = Array.isArray(plan?.cells) ? plan.cells : [];
  const allowed = Boolean(env.CI) && isLocalBackend(env);
  const roles = allowed ? [...new Set(cells.map((cell) => cell.role))] : [];
  const reports = roles.map((role) => driveRole(role, { root, out, env, exec })).filter(Boolean);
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
    reasons: allowed ? judged.reasons : [`runs only in CI against ${LOCAL_BACKEND}`],
    ...(allowed ? {} : { verdict: "CANNOT_RUN", exitCode: 2 }),
    testedSha: env.VERIFY_TESTED_SHA ?? null,
    controllerSha: env.GITHUB_SHA ?? null,
    executed: record.cells.filter((cell) => cell.status !== "skipped").length,
    cells: record.cells,
    notExercised: plan?.notExercised ?? [],
  };
  writeFileSync(path.join(out, "verdict.json"), JSON.stringify(verdict, null, 2));
  return verdict;
}
