/**
 * Obtain the function spec of a Convex deployment, and prove WHICH deployment.
 *
 * ⚠️ The dangerous failure here is not "no spec". It is a spec from the wrong
 * deployment. A preview key makes every Convex command address a preview
 * deployment, which would answer every question confidently about a backend no
 * user is served by — the same shape as the 2026-08-07 targeting error, and the
 * reason `deploy-production.yml` deliberately does not name its secrets
 * `CONVEX_DEPLOY_KEY`. So the deployment URL is asserted against the expected
 * one, and a mismatch is a hard failure rather than a warning.
 *
 * ⚠️ Missing credentials produce UNAVAILABLE, never PASS. An unexecuted check
 * that reports success is worse than no check.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseSelfHostedUrl } from "../releaseTarget.ts";
import { compareCodeUnits } from "./compareCodeUnits.mjs";
import { specProblems } from "./specIndex.mjs";

/**
 * Strip anything credential-shaped before it reaches a log.
 *
 * ⚠️ This is not paranoia about a hypothetical sink. The scheduled job runs in
 * GitHub Actions on a PUBLIC repository, so everything it prints is published —
 * the same property `deploy-production.yml` documents about `convex deploy`
 * output. And the Convex CLI does echo credential-derived material back in
 * errors: a malformed configuration produced
 * `.../api/deployment/%20auto/team_and_project`, echoing the deployment portion
 * it had parsed. A deploy key is `prod:<deployment>|<secret>`, so the same class
 * of message can carry the secret half.
 *
 * Two passes, because neither alone is enough: exact values of credentials we
 * know we passed (precise, catches any shape), and the structural key pattern
 * (catches a credential we did not supply, such as one read from a config file).
 */
export function redact(text) {
  let out = String(text ?? "");
  // Every secret-shaped value this process was HANDED, by exact match.
  //
  // Widened from three named variables to any KEY/TOKEN/SECRET/PASSWORD in
  // the environment: the cross-family reviewer pointed out that a Convex or
  // Node error can carry a credential this list never mentioned, and the
  // earlier version only knew about three. Exact-value matching cannot
  // over-redact, which matters here — an earlier pattern-based attempt ate
  // literal-union signatures and destroyed the diagnostic.
  for (const [name, value] of Object.entries(process.env)) {
    if (!value || value.length <= 8) continue;
    if (!/KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL/i.test(name)) continue;
    out = out.split(value).join("[REDACTED]");
  }
  // ⚠️ Anchored on the actual Convex key prefixes rather than "anything with a
  // pipe in it". The looser pattern also ate literal-union signatures — a
  // validator rendered as `OPENING_STOCK|SOMETHINGLONGENOUGH` matched it — which
  // would have silently destroyed the diagnostic this tool exists to produce.
  // An over-eager redactor is its own kind of unreadable log.
  out = out.replace(/\b(prod|dev|preview|project):[A-Za-z0-9_-]+\|[A-Za-z0-9+/=_-]{12,}/g, "[REDACTED]");
  // `Bearer <token>` is an unambiguous shape and appears in HTTP error
  // echoes. Anchored on the keyword so it cannot swallow ordinary text.
  return out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, "Bearer [REDACTED]");
}

/**
 * Read a spec file from a BOUNDED location.
 *
 * ⚠️ Every path that reaches the filesystem goes through here — the live spec,
 * a rendered current spec, and a release candidate alike. An earlier revision
 * bounded only the first of those, so adding `--current` quietly reopened the
 * same door two more times. One reader means one place where the rule lives,
 * and no way to add a third caller that forgets it.
 *
 * ⚠️ Bounded rather than arbitrary: this runs unattended and is invoked by
 * agents as well as people, and a spec path is legitimately either inside the
 * workspace or a downloaded artifact in the temp directory.
 *
 * ⚠️ realpath, not resolve. `path.resolve` collapses `..` but does NOT follow
 * symlinks, so a link sitting inside the workspace and pointing anywhere on the
 * filesystem would pass a purely lexical check. Both sides are canonicalized so
 * the comparison is between real locations.
 */
export function readSpecFile(specFile) {
  let canonical;
  try {
    canonical = fs.realpathSync(path.resolve(specFile));
  } catch {
    throw new Error(`No readable spec file at ${specFile}`);
  }
  const allowed = [process.cwd(), os.tmpdir()].flatMap((dir) => {
    try {
      return [fs.realpathSync(path.resolve(dir))];
    } catch {
      return [];
    }
  });
  const inside = (dir) => canonical === dir || canonical.startsWith(dir + path.sep);
  if (!allowed.some(inside)) {
    throw new Error(
      `Refusing to read a spec from outside the workspace or temp directory: ${canonical}`
    );
  }
  return JSON.parse(fs.readFileSync(canonical, "utf8"));
}

/** Ladder rungs, most-preferred first. Each names WHY it is where it is. */
export const RUNGS = [
  {
    name: "ENV_OPERATOR_KEY",
    env: "CONVEX_PROD_OPERATOR_KEY",
    unattended: false,
    note: "environment secret on `production`; reaching it requires a human approval per run",
  },
];

// ⚠️ On Windows `pnpm` is a `.cmd` shim. execFileSync cannot resolve it at all
// without a shell (`ENOENT`), and since the CVE-2024-27980 fix Node refuses to
// spawn `.cmd` without one even when found (`EINVAL`). CI is Linux, so this
// would only ever have broken for a human reproducing a scheduled result
// locally — precisely when a control most needs to work. The arguments are
// internal constants and the credential travels in `env`, never in argv, so
// enabling the shell adds no injection surface.
const IS_WINDOWS = process.platform === "win32";
const PNPM = IS_WINDOWS ? "pnpm.cmd" : "pnpm";

export function runConvex(args, env, options = {}) {
  return execFileSync(PNPM, ["exec", "convex", ...args], {
    shell: IS_WINDOWS,
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
}

// Key-sorted at every level, so the same spec has one digest.
const canonical = (value) =>
  JSON.stringify(value, (_key, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.keys(v).sort(compareCodeUnits).map((k) => [k, v[k]]))
      : v
  );

/** @param {unknown} spec */
export const specDigest = (spec) => createHash("sha256").update(canonical(spec)).digest("hex");

/** @param {unknown} attempt the locator's answer, as an object or its JSON */
function parseAttempt(attempt) {
  try {
    const a = typeof attempt === "string" ? JSON.parse(attempt) : attempt;
    const started = Date.parse(a.startedAt);
    const completed = Date.parse(a.completedAt);
    if (!Number.isSafeInteger(a.runId) || !Number.isSafeInteger(a.runAttempt)) return null;
    return Number.isFinite(started) && Number.isFinite(completed) ? { ...a, started, completed } : null;
  } catch {
    return null;
  }
}

/**
 * SCRUM-1070: is this document the release's read-back of the expected
 * self-hosted instance at the expected commit, whole and unmodified, and (for
 * the monitor) from the expected deploy attempt? Anything else is no evidence.
 * `attempt` is omitted only by the capture, whose attempt has not finished.
 *
 * @param {any} doc
 * @param {{ instance: string|undefined, commit: string|undefined, attempt?: unknown }} expected
 * @returns {{ ok: true, spec: any } | { ok: false, reason: string }}
 */
export function checkEvidence(doc, expected) {
  const { instance, commit } = expected;
  const no = (/** @type {string} */ reason) => /** @type {{ok: false, reason: string}} */ ({ ok: false, reason });
  if (typeof doc?.unavailable === "string") return no(doc.unavailable);
  if (doc?.schema !== 1) return no("not a live-spec evidence document (unknown schema)");
  if (!instance || doc.instance !== instance) {
    return no(`the evidence is from instance ${JSON.stringify(doc.instance)}, not the expected ${JSON.stringify(instance)}`);
  }
  if (!/^[0-9a-f]{40}$/.test(commit ?? "") || doc.commit !== commit) {
    return no(`the evidence commit ${JSON.stringify(doc.commit)} is not the deployed commit ${JSON.stringify(commit)}`);
  }
  if (!/^\d{4}-\d\d-\d\dT/.test(doc.capturedAt) || !Number.isFinite(Date.parse(doc.capturedAt))) {
    return no("the evidence has no readable capture timestamp");
  }
  if (!parseSelfHostedUrl(String(doc.spec?.url ?? "")).ok) return no("the spec's URL is not a self-hosted https origin");
  if (!Array.isArray(doc.spec.functions) || doc.spec.functions.length === 0) return no("the spec lists no functions");
  const problems = specProblems(doc.spec);
  if (problems.length) return no(`the spec is not in the shape this control understands: ${problems.slice(0, 3).join("; ")}`);
  if (doc.entryCount !== doc.spec.functions.length) {
    return no(`the evidence declares ${JSON.stringify(doc.entryCount)} entries and holds ${doc.spec.functions.length}`);
  }
  if (doc.specSha256 !== specDigest(doc.spec)) return no("the spec does not match its recorded digest");
  const unbound = "attempt" in expected ? attemptProblem(doc, expected.attempt) : null;
  if (unbound) return no(unbound);
  return { ok: true, spec: doc.spec };
}

/** Why the evidence is not from this deploy attempt, or null when it is. */
function attemptProblem(doc, attempt) {
  const deploy = parseAttempt(attempt);
  if (!deploy) return "the deploy attempt to check the evidence against is unknown";
  if (doc.runId !== deploy.runId) return `the evidence is from run ${JSON.stringify(doc.runId)}, not ${deploy.runId}`;
  if (doc.runAttempt !== deploy.runAttempt) {
    return `the evidence is from attempt ${JSON.stringify(doc.runAttempt)}, not ${deploy.runAttempt}`;
  }
  const captured = Date.parse(doc.capturedAt);
  return captured < deploy.started || captured > deploy.completed ? "the evidence was captured outside that deploy attempt" : null;
}

/**
 * @param {Parameters<typeof fetchDeployedSpec>[0] & {}} options
 * @returns {ReturnType<typeof fetchDeployedSpec>}
 */
function fromEvidence({ evidenceFile, expectedDeployment, deployedSha, attempt }) {
  let checked;
  try {
    checked = checkEvidence(readSpecFile(evidenceFile), { instance: expectedDeployment, commit: deployedSha, attempt });
  } catch (error) {
    checked = { ok: /** @type {const} */ (false), reason: `no readable live-spec evidence: ${/** @type {Error} */ (error).message}` };
  }
  if (!checked.ok) return { ok: false, unavailable: true, reason: checked.reason, tried: [] };
  return { ok: true, spec: checked.spec, url: checked.spec.url, rung: "DEPLOY_EVIDENCE" };
}

/**
 * @param {{ specFile?: string, evidenceFile?: string, attempt?: unknown, deployedSha?: string, expectedDeployment?: string, allowWorkstation?: boolean }} options
 * @returns {{ ok: true, spec: object, url: string, rung: string }
 *          | { ok: false, unavailable: true, reason: string, tried: string[] }}
 */
export function fetchDeployedSpec(options = {}) {
  const { specFile, expectedDeployment, allowWorkstation = false } = options;
  const tried = [];

  // The monitor's source. It returns or refuses here: it never reaches a
  // credential rung, so there is nothing for it to fall back to.
  if (options.evidenceFile) return fromEvidence(options);

  // An explicitly supplied spec file is not a credential rung — it is evidence
  // handed in by the caller, and it is still identity-checked below.
  if (specFile) {
    return finish(readSpecFile(specFile), "SUPPLIED_FILE", expectedDeployment);
  }

  for (const rung of RUNGS) {
    const key = process.env[rung.env];
    if (!key) {
      tried.push(`${rung.name}: absent (${rung.note})`);
      continue;
    }
    // ⚠️ ONLY THE FETCH AND THE PARSE LIVE INSIDE THIS `try`. `finish()` IS
    // DELIBERATELY OUTSIDE IT.
    //
    // `finish()` throws when the spec came from the WRONG DEPLOYMENT, or when
    // the expected identity is malformed. While that call sat inside the catch,
    // both throws were swallowed, recorded as "this rung failed", and the loop
    // moved on — so a successfully-read spec addressing the wrong backend came
    // out as `unavailable: true` with the reason "no credential could read the
    // production function spec".
    //
    // That reason is FALSE. The credential DID read a spec. Only the true cause
    // survived, buried inside `tried[0]`, while the headline sent the responder
    // to investigate credentials when the actual problem was that the control
    // was pointed at a backend nobody is served by. The module header above
    // calls a mismatch a HARD failure; the control flow had made it a soft one.
    //
    // A genuine command, auth or parse failure still falls through to the next
    // rung, exactly as before. Only the identity verdict is now allowed out.
    let parsed;
    try {
      // No `--prod`: the deploy key itself selects the deployment. Passing both
      // invites a disagreement between them that neither side reports.
      parsed = JSON.parse(runConvex(["function-spec"], { CONVEX_DEPLOY_KEY: key }));
    } catch (error) {
      tried.push(`${rung.name}: failed — ${firstLine(error)}`);
      continue;
    }
    return finish(parsed, rung.name, expectedDeployment);
  }

  // The workstation account token can read production, but it is also the
  // credential that can DEPLOY production. It is never a CI rung; it exists so
  // a human can reproduce a scheduled result locally.
  if (allowWorkstation) {
    // Same split as the rung loop above, and for the same reason: a wrong
    // deployment is a verdict, not a rung that did not work.
    let parsed;
    let read = false;
    try {
      // ⚠️ `--prod` selects the production deployment OF A CONFIGURED PROJECT.
      // Without `CONVEX_DEPLOYMENT` (normally from `.env.local`) the CLI has no
      // project to resolve and fails with "No CONVEX_DEPLOYMENT set" — which is
      // a configuration gap, not an authorization one, and the two must not be
      // reported as the same thing.
      parsed = JSON.parse(runConvex(["function-spec", "--prod"], {}));
      read = true;
    } catch (error) {
      tried.push(`WORKSTATION_ACCOUNT: failed — ${firstLine(error)}`);
    }
    // `read` rather than a truthiness test on `parsed`: a spec that legitimately
    // parses to `null` or `0` must still reach the identity check.
    if (read) return finish(parsed, "WORKSTATION_ACCOUNT", expectedDeployment);
  } else {
    tried.push("WORKSTATION_ACCOUNT: not attempted (requires --allow-workstation)");
  }

  return {
    ok: false,
    unavailable: true,
    reason: "no credential could read the production function spec",
    tried,
  };
}

// ⚠️ The Convex CLI prints Node and npm warnings to stderr before anything
// real. Reporting the first stderr line verbatim made a failed fetch read
// "ExperimentalWarning: localStorage is not available", while the actual cause
// ("Couldn't parse deployment name") sat two lines below it. A control whose
// failure message names the wrong thing costs more time than one that says
// nothing at all.
const NOISE = /ExperimentalWarning|trace-warnings|npm warn|Unknown project config|^\(node:\d+\)/;

function firstLine(error) {
  for (const stream of [error?.stderr, error?.stdout, error?.message]) {
    const line = String(stream ?? "")
      .split("\n")
      .map((l) => l.trim())
      .find((l) => l && !NOISE.test(l));
    if (line) return redact(line);
  }
  return "unknown error";
}

/**
 * A Convex deployment name as it appears in the spec URL host — `kindly-hound-172`
 * in `https://kindly-hound-172.convex.cloud`.
 *
 * Shared with the CLI on purpose: the monitor decides whether an identity was
 * SUPPLIED using the same rule that decides whether it MATCHES, so a value can
 * never be good enough to accept and too malformed to compare.
 */
export function isDeploymentName(value) {
  return typeof value === "string" && /^[a-z0-9][a-z0-9-]*$/.test(value);
}

function finish(spec, rung, expectedDeployment) {
  const url = typeof spec?.url === "string" ? spec.url : "";
  if (expectedDeployment !== undefined) {
    // ⚠️ EMPTY OR MALFORMED IS A MISCONFIGURATION, NOT AN OPT-OUT.
    //
    // The test was `if (expectedDeployment)`, so an EMPTY STRING skipped the
    // comparison silently. That is exactly what a missing GitHub Actions
    // variable produces: `${{ vars.X }}` expands to `""` rather than to
    // nothing, and `??` does not skip `""`. The guard the workflow comment
    // describes as binding was therefore inert, and the run reported a
    // confident verdict without ever identifying which deployment it read.
    //
    // `undefined` still means "no identity check was requested", which a local
    // run may legitimately choose. Anything else means one WAS requested, and a
    // request we cannot honour must refuse rather than quietly skip.
    if (!isDeploymentName(expectedDeployment)) {
      throw new Error(
        `Expected deployment is set but is not a deployment name: ` +
          `${JSON.stringify(expectedDeployment)}. Refusing to report without verifying ` +
          `which deployment the spec came from.`
      );
    }
    const host = url.replace(/^https?:\/\//, "").split(".")[0];
    if (host !== expectedDeployment) {
      throw new Error(
        `Spec is from deployment "${host}" but "${expectedDeployment}" was expected. ` +
          `Refusing to report on a deployment nobody is served by.`
      );
    }
  }
  return /** @type {{ok: true, spec: object, url: string, rung: string}} */ ({
    ok: true,
    spec,
    url,
    rung,
  });
}
