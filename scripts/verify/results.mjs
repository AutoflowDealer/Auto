/**
 * SCRUM-1151 step 3, part 4: what the browser run saw, in the shape the judge reads. Pure.
 */
const CELL_FIELDS = ["feature", "route", "role", "language", "viewport", "expect"];
const PLAYWRIGHT_STATUS = { expected: "passed", flaky: "passed", skipped: "skipped" };

/** The test title of a cell. The spec names its tests with it and the record is read back by it. */
export const cellTitle = (cell) => [cell.feature, cell.role, cell.language, cell.viewport, cell.expect].join(" ");

function specsOf(suite) {
  return [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specsOf)];
}

function resultOf(cell, test) {
  const runs = test.results?.length ?? 0;
  const status = PLAYWRIGHT_STATUS[test.status] ?? "failed";
  const attempts = Math.max(runs, test.status === "flaky" ? 2 : 1);
  return { ...Object.fromEntries(CELL_FIELDS.map((field) => [field, cell[field]])), status, attempts };
}

/** A report that carries its own errors cannot vouch for a pass; what failed in it still failed. */
function resultsIn(report, required) {
  const broken = Boolean(report?.errors?.length);
  const tests = (report?.suites ?? []).flatMap(specsOf).flatMap((spec) =>
    spec.file?.endsWith("verify.spec.ts")
      ? (spec.tests ?? []).filter((test) => test.projectName === "verify").map((test) => ({ title: spec.title, test }))
      : [],
  );
  return tests
    .flatMap(({ title, test }) => (required.has(title) ? [resultOf(required.get(title), test)] : []))
    .filter((result) => !(broken && result.status === "passed"));
}

/**
 * A required cell that no report mentions stays out of the record, so the judge sees it is missing.
 *
 * @param {{ cells: any[], reports: any[], head: string, mapDigest: string }} input Playwright JSON reports
 */
export function recordFrom({ cells, reports, head, mapDigest }) {
  const required = new Map(cells.map((cell) => [cellTitle(cell), cell]));
  return { head, mapDigest, cells: reports.flatMap((report) => resultsIn(report, required)) };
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
