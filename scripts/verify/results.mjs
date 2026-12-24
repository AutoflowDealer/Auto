/**
 * SCRUM-1151 step 3, part 4: what the browser run saw, in the shape the judge reads. Pure.
 */
const CELL_FIELDS = ["feature", "route", "role", "language", "viewport", "expect"];
/** The only backend a run may be driven against. */
export const LOCAL_BACKEND = "127.0.0.1:3210";
const PLAYWRIGHT_STATUS = { expected: "passed", flaky: "passed", skipped: "skipped" };

/** The test title of a cell, all six fields. The spec names its tests with it and the record is read back by it. */
export const cellTitle = (cell) => CELL_FIELDS.map((field) => cell[field]).join(" ");

/** The evidence folder of a cell. The route is left out: it holds path separators. */
export const cellFolder = (cell) => [cell.feature, cell.role, cell.language, cell.viewport, cell.expect].join("-");

function specsOf(suite) {
  return [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specsOf)];
}

/** A pass needs proof: an attempt, and the last one's own status says passed. */
function statusOf(test) {
  const status = PLAYWRIGHT_STATUS[test.status] ?? "failed";
  return status === "passed" && test.results?.at(-1)?.status !== "passed" ? "failed" : status;
}

/** The innermost step that failed. */
function failedStep(steps = []) {
  const step = steps.find(({ error }) => error);
  return step && (failedStep(step.steps) ?? step);
}

/**
 * Why a cell failed, for a public log: the fixed title of a `test.step` in the trusted spec. Never the
 * error's own text, which can quote a candidate page.
 */
function whyOf(test) {
  const last = test.results?.at(-1);
  return failedStep(last?.steps)?.title ?? (last?.status === "timedOut" ? "the cell ran out of time" : "outside the named checks");
}

function resultOf(cell, test) {
  const runs = test.results?.length ?? 0;
  const status = statusOf(test);
  const attempts = Math.max(runs, test.status === "flaky" ? 2 : 1);
  return { ...Object.fromEntries(CELL_FIELDS.map((field) => [field, cell[field]])), status, attempts, ...(status === "failed" ? { why: whyOf(test) } : {}) };
}

/**
 * A report with errors of its own, or from a Playwright that did not end cleanly while showing only
 * passes, vouches for none of them. What failed, or needed a retry, still counts.
 */
function resultsIn({ role, report, status }, cells) {
  // Only the role this invocation was started for.
  const required = new Map(cells.filter((cell) => cell.role === role).map((cell) => [cellTitle(cell), cell]));
  const tests = (report?.suites ?? []).flatMap(specsOf).flatMap((spec) =>
    spec.file?.endsWith("verify.spec.ts")
      ? (spec.tests ?? []).filter((test) => test.projectName === "verify").map((test) => ({ title: spec.title, test }))
      : [],
  );
  const results = tests.flatMap(({ title, test }) => (required.has(title) ? [resultOf(required.get(title), test)] : []));
  const shown = results.some((result) => result.status === "failed" || result.attempts > 1);
  const broken = Boolean(report?.errors?.length) || (status !== 0 && !shown);
  return results.filter((result) => !(broken && result.status === "passed"));
}

/**
 * A required cell that no report mentions stays out of the record, so the judge sees it is missing.
 *
 * @param {{ cells: any[], reports: { role: string, report: any, status: number | null }[],
 *   head: string, mapDigest: string }} input each role's Playwright JSON report and exit status
 */
export function recordFrom({ cells, reports, head, mapDigest }) {
  return { head, mapDigest, cells: reports.flatMap((driven) => resultsIn(driven, cells)) };
}

/**
 * Counts what the backend refused on a Convex sync socket. A query error arrives there, not as an HTTP
 * status. `transitions` shows the watch was not blind.
 */
export function syncWatch() {
  const seen = { transitions: 0, failures: 0, unreadable: 0, authRetries: 0 };
  const chunks = new Map();

  function read(message) {
    if (message.type === "TransitionChunk") {
      const parts = chunks.get(message.transitionId) ?? new Map();
      chunks.set(message.transitionId, parts.set(message.partNumber, message.chunk));
      if (parts.size < message.totalParts) return;
      chunks.delete(message.transitionId);
      read(JSON.parse(Array.from({ length: message.totalParts }, (_, index) => parts.get(index)).join("")));
    } else if (message.type === "Transition") {
      seen.transitions += 1;
      seen.failures += message.modifications.filter((change) => change.type === "QueryFailed").length;
    } else if (message.type === "AuthError") {
      // The client answers it by fetching a new token. A screen that stays refused fails on its own checks.
      seen.authRetries += 1;
    } else if (message.type === "FatalError" || message.success === false) {
      seen.failures += 1;
    }
  }

  return {
    seen,
    /** Transitions whose parts have not all arrived. */
    pending: () => chunks.size,
    /** @param {string | Buffer} payload */
    frame(payload) {
      try {
        read(JSON.parse(String(payload)));
      } catch {
        seen.unreadable += 1;
      }
    },
  };
}

/**
 * The Convex sync sockets of one screen, each read on its own: parts of one socket are never joined
 * with another's. Only a socket to `localHost` is read; one to any other host is counted as foreign.
 *
 * @param {string} localHost
 */
export function syncSockets(localHost) {
  const watches = [];
  let foreign = 0;
  return {
    /** The watch for this socket's frames, or null when it is not to be read. @param {string} url */
    open(url) {
      const { host, pathname } = new URL(url);
      if (!/\/api\/[^/]+\/sync$/.test(pathname)) return null;
      if (host !== localHost) {
        foreign += 1;
        return null;
      }
      const watch = syncWatch();
      watches.push(watch);
      return watch;
    },
    seen() {
      const total = { transitions: 0, failures: 0, unreadable: 0, authRetries: 0, pending: 0, foreign };
      for (const watch of watches) {
        for (const [name, count] of Object.entries(watch.seen)) total[name] += count;
        total.pending += watch.pending();
      }
      return total;
    },
  };
}
