// SCRUM-1178: what the signed-in runner publishes about each violation, so that a
// defect can be told from an explorer artefact. verdict.json and the job log are
// PUBLIC, so this is an allow list: every string that leaves here is built from
// fixed words, the audited route names, Convex function names, a static test
// id or a literal label of our own source. Nothing typed, no record id and no console text is copied. It reports only:
// no verdict reads it. Pure functions over `bombadil trace --json` states
// (manual, "Inspecting test results": https://antithesishq.github.io/bombadil/).
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { SCREEN_AUDIT_ROUTES } from "../../playwright/fixtures/screenAuditRoutes.ts";
import { readConsoleLabels, repoRoot } from "./consoleLabels.mjs";
import { parseStates } from "./trace.mjs";

const MAX_DETAILS_PER_PROPERTY = 5;
const MAX_MESSAGES = 5;
const MAX_TEST_IDS = 10;

const UNKNOWN = "unknown";
const STATIC_TEST_ID = /^[a-z]+(?:-[a-z]+)*$/;
const ROUTE_WORDS = new Set([
  ...SCREEN_AUDIT_ROUTES.flatMap((route) => route.split("/")),
  "api",
  "deal",
  "sign-in",
  "sign-up",
]);

/** The route of `url` with the organisation and every unknown segment replaced. */
export function routeTemplate(url, { origin, orgId }) {
  if (typeof url !== "string" || url === "") return UNKNOWN;
  let parsed;
  try {
    parsed = new URL(url, origin);
  } catch {
    return UNKNOWN;
  }
  if (parsed.origin !== new URL(origin).origin) return "off-origin";
  const segments = parsed.pathname.split("/").filter((segment) => segment !== "");
  return `/${segments.map((segment) => templateSegment(segment, orgId)).join("/")}`;
}

function templateSegment(segment, orgId) {
  if (segment === orgId) return ":org";
  return ROUTE_WORDS.has(segment) ? segment : ":id";
}

const ERROR_CLASSES = [
  "AbortError",
  "ChunkLoadError",
  "ConvexError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "Server Error",
  "Error",
];
const errorClass = (text) => ERROR_CLASSES.find((name) => text.includes(name)) ?? UNKNOWN;

// The only words the grouping hash may see. A name, a number or an id is not
// among them, so the public hash cannot be used to confirm a guess at one.
const SHAPE_WORDS = new Set(
  ("and before call cannot chunk client code connection could did does each error " +
    "expected failed fetch for found from function has invalid key load loading match mutation " +
    "network not null object promise property query read reading render request resource " +
    "response server should status syntax the timeout type uncaught undefined unexpected " +
    "unique value was websocket while with").split(" "),
);

// Cut only where no id goes on: at spaces, quotes and brackets. An id with dashes,
// dots, digits or slashes then stays one token, so no part of it reaches the hash.
const TOKEN_BREAK = /[\s"'`()[\]{}<>,;|]+/;
// A word, once the punctuation a sentence puts around it is set aside.
const WHOLE_WORD = /^[.:!?]*([a-z]+)[.:!?]*$/;

function shapeHash(message) {
  const tokens = message.toLowerCase().split(TOKEN_BREAK).filter(Boolean);
  const shape = tokens
    .map((token) => {
      const word = WHOLE_WORD.exec(token)?.[1];
      return SHAPE_WORDS.has(word) ? word : "_";
    })
    .join(" ")
    .replace(/_(?: _)+/g, "_");
  return createHash("sha256").update(shape).digest("hex").slice(0, 8);
}

function messageKind(message, where) {
  const react = /Minified React error #(\d{1,4})\b/.exec(message);
  if (react) return `react-error #${react[1]}`;
  if (/^(?:Warning: )?(?:Hydration failed|A tree hydrated|Text content (?:does|did) not match)/.test(message)) {
    return "hydration";
  }
  const resource = /^Failed to load resource: the server responded with a status of (\d{3})\b/.exec(message);
  if (resource) {
    const url = /https?:\/\/\S+/.exec(message)?.[0];
    return `resource ${resource[1]} ${routeTemplate(url, where)}`;
  }
  // The prefix is the error's name: Next prints a caught render error with
  // console.error(error), and Bombadil keeps the first line of its description.
  const convex = /^(?:(?:Convex)?Error: )?\[CONVEX ([QMA])\(([A-Za-z][\w/]*:[A-Za-z]\w*)\)\]/.exec(message);
  if (convex) {
    // A name is published only when its module is a file under convex/.
    const [module] = convex[2].split(":");
    const name = existsSync(join(repoRoot(), "convex", `${module}.ts`)) ? convex[2] : UNKNOWN;
    return `convex ${convex[1]} ${name} ${errorClass(message.slice(convex[0].length))}`;
  }
  const uncaught = /^Uncaught (?:\(in promise\) )?(\w+)/.exec(message);
  if (uncaught && ERROR_CLASSES.includes(uncaught[1])) return `uncaught ${uncaught[1]}`;
  return "unclassified";
}

const MAX_LABEL_FILES = 3;
let repoLabels;

/** Ours when the message starts with a label of our source: names the file, copies nothing. */
function ownLabel(text, labels) {
  const found = labels.find(
    ({ label, whole }) =>
      text.startsWith(label) && (!whole || [undefined, " "].includes(text[label.length])),
  );
  if (!found) return null;
  return {
    kind: `app ${found.files.slice(0, MAX_LABEL_FILES).join(", ")} "${found.label}"`,
    hash: createHash("sha256").update(found.label).digest("hex").slice(0, 8),
  };
}

/**
 * A console message as its kind and a hash: of our own label when it starts with
 * one, otherwise of its fixed words only.
 */
export function classifyConsoleMessage(message, where) {
  const text = String(message);
  const labels = where.labels ?? (repoLabels ??= readConsoleLabels());
  return ownLabel(text, labels) ?? { kind: messageKind(text, where), hash: shapeHash(text) };
}

const snapshot = (state, name) =>
  state?.metadata?.snapshots?.find((entry) => entry?.name === name)?.value;
const known = (value, type) => (typeof value === type ? value : UNKNOWN);

const ACTIONS = new Set([
  "Back", "Forward", "Reload", "Wait", "Click", "DoubleClick", "TypeText", "PressKey",
  "ScrollUp", "ScrollDown", "SetFileInputFiles", "MouseDrag", "SetViewport",
]);
const CUSTOM_ACTIONS = new Set(["settle", "goToLanding"]);

/** The kind of an action, never its target, text or value. */
function actionKind(action) {
  if (action === null) return "none";
  const kind = typeof action === "string" ? action : Object.keys(action ?? {})[0];
  if (kind === "Custom" && CUSTOM_ACTIONS.has(action.Custom?.name)) {
    return `Custom:${action.Custom.name}`;
  }
  return ACTIONS.has(kind) ? kind : UNKNOWN;
}

function denial(state) {
  const facts = snapshot(state, "deniedFacts");
  return {
    denied: known(facts?.denied, "boolean"),
    strayContent: known(facts?.strayContent, "number"),
  };
}

/** Which half of roleRespectsRouteGuards gave way, out of Bombadil's violation tree. */
function guardPart(violation) {
  const failed = violation?.violation?.Always?.violation;
  if (failed?.False) return "content-on-screen";
  if (failed?.Eventually) return "no-denial-within-10s";
  return UNKNOWN;
}

function guardDetail(violation, state, previous) {
  const facts = snapshot(state, "deniedFacts");
  // The selectors are the spec's fixed STRAY_CONTENT list; keep only their counts.
  const bySelector = facts?.strayBySelector;
  return {
    part: guardPart(violation),
    ...denial(state),
    carriedContent: known(facts?.carriedContent, "number"),
    strayBySelector:
      bySelector === undefined
        ? UNKNOWN
        : Object.fromEntries(
            Object.entries(bySelector).filter(
              ([selector, count]) => /^main [a-z[\]-]+$/.test(selector) && typeof count === "number",
            ),
          ),
    strayTestIds: Array.isArray(facts?.strayTestIds)
      ? facts.strayTestIds
          .filter((id) => typeof id === "string" && STATIC_TEST_ID.test(id))
          .sort((a, b) => a.localeCompare(b))
          .slice(0, MAX_TEST_IDS)
      : UNKNOWN,
    previous: denial(previous),
  };
}

function consoleDetail(state, where) {
  const entries = snapshot(state, "consoleErrors");
  if (!Array.isArray(entries)) return { count: UNKNOWN, messages: [] };
  const groups = new Map();
  for (const entry of entries) {
    const found = classifyConsoleMessage(entry?.message ?? "", where);
    const key = `${found.kind} ${found.hash}`;
    const group = groups.get(key) ?? { ...found, count: 0 };
    groups.set(key, { ...group, count: group.count + 1 });
  }
  return { count: entries.length, messages: [...groups.values()].slice(0, MAX_MESSAGES) };
}

function describe(violation, states, position, where) {
  const state = states[position];
  const previous = states[position - 1];
  const property = /^[A-Za-z]+$/.test(violation?.name ?? "") ? violation.name : UNKNOWN;
  const time = state?.metadata?.timestamp;
  const start = states[0]?.metadata?.timestamp;
  const settled = snapshot(state, "pageSettled");
  const detail = {
    property,
    state: known(state?.index, "number"),
    // Trace timestamps are microseconds.
    msSinceEntryStart:
      typeof time === "number" && typeof start === "number"
        ? Math.round((time - start) / 1000)
        : UNKNOWN,
    route: routeTemplate(state?.metadata?.state?.url, where),
    previousRoute: previous ? routeTemplate(previous.metadata?.state?.url, where) : "none",
    lastAction: actionKind(state?.metadata?.action),
    settled: known(settled, "boolean"),
    occurrences: 1,
  };
  if (property === "roleRespectsRouteGuards") detail.guard = guardDetail(violation, state, previous);
  if (property === "noConsoleErrors") detail.console = consoleDetail(state, where);
  return detail;
}

/**
 * The publishable details of every violation in a trace: states that differ only
 * in when they happened are counted once, and each property keeps its first few.
 * `omitted` counts the violating states beyond that cap. It never throws: this
 * only reports, and the runner's verdict must not depend on it.
 */
export function describeViolations(jsonLines, where) {
  try {
    return collect(jsonLines, where);
  } catch {
    return { details: [{ property: "unavailable" }], omitted: 0 };
  }
}

function collect(jsonLines, where) {
  const states = parseStates(jsonLines);
  const details = new Map();
  let omitted = 0;
  states.forEach((state, position) => {
    for (const violation of state?.metadata?.violations ?? []) {
      const detail = describe(violation, states, position, where);
      const key = JSON.stringify({ ...detail, state: 0, msSinceEntryStart: 0 });
      const seen = details.get(key);
      if (seen) {
        seen.occurrences += 1;
      } else if (
        [...details.values()].filter((d) => d.property === detail.property).length <
        MAX_DETAILS_PER_PROPERTY
      ) {
        details.set(key, detail);
      } else {
        omitted += 1;
      }
    }
  });
  return { details: [...details.values()], omitted };
}
