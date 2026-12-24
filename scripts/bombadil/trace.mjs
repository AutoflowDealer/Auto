// SCRUM-1005: readers for `bombadil trace <file> --json` output, one JSON object
// per state. Pure functions: the runner and its tests share this one parser, so
// every count below is over the same list of parsed states.

/** The JSON objects (one per state) from `bombadil trace --json` output. */
export function parseStates(jsonLines) {
  const states = [];
  for (const line of jsonLines.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    try {
      states.push(JSON.parse(line));
    } catch {
      // A non-JSON line is not a state.
    }
  }
  return states;
}

/** The http(s) URL of a state, or undefined (chrome-error://, no url). */
function webUrl(state) {
  try {
    const url = new URL(state.metadata.state.url);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The parsed states, or with `origin` only those on that origin. The count is
 * what the minimum is compared with, so an off-origin or error page never
 * counts as exploring the app.
 */
export function countStates(jsonLines, origin) {
  const states = parseStates(jsonLines);
  if (origin === undefined) return states.length;
  const wanted = new URL(origin).origin;
  return states.filter((state) => webUrl(state)?.origin === wanted).length;
}

/**
 * Parsed http(s) states on another origin. Reported, not judged: in CI Clerk's
 * dev-instance handshake may legitimately bounce through a Clerk domain, so the
 * verdict does not depend on this number.
 */
export function offOriginStates(jsonLines, origin) {
  const wanted = new URL(origin).origin;
  return parseStates(jsonLines).filter((state) => {
    const url = webUrl(state);
    return url !== undefined && url.origin !== wanted;
  }).length;
}

/**
 * Origin and pathname of the FIRST parsed state, or undefined when the trace has
 * no state or the first one is not an http(s) page (chrome-error://). A signed-in
 * run uses it to see whether the session was alive when exploration began.
 */
export function firstPage(jsonLines) {
  const [state] = parseStates(jsonLines);
  if (state === undefined) return undefined;
  const url = webUrl(state);
  return url === undefined
    ? undefined
    : { origin: url.origin, pathname: url.pathname };
}

/** Parsed on-origin states whose pathname satisfies `predicate`. */
export function countStatesWhere(jsonLines, origin, predicate) {
  const wanted = new URL(origin).origin;
  return parseStates(jsonLines).filter((state) => {
    const url = webUrl(state);
    return url?.origin === wanted && predicate(url.pathname);
  }).length;
}

/** The value of the spec extractor of that name in a state, if it recorded one. */
function snapshotValue(state, name) {
  return (state.metadata?.snapshots ?? []).find((s) => s.name === name)?.value;
}

/** Whether the page had had the time to render when this state was taken. */
const isSettled = (state) => snapshotValue(state, "pageSettled") === true;

/** The denial heading, counted only once the page had settled. */
const showedDenial = (state) =>
  isSettled(state) && snapshotValue(state, "deniedFacts")?.denied === true;

/** The pathname of every settled on-origin state, one per state, in order. */
export function settledStatePaths(jsonLines, origin) {
  const wanted = new URL(origin).origin;
  return parseStates(jsonLines).flatMap((state) => {
    const url = webUrl(state);
    return url?.origin === wanted && isSettled(state) ? [url.pathname] : [];
  });
}

/**
 * On-origin states on a path satisfying `predicate` that showed the denial
 * heading once settled. A guard probe needs at least one, or its property never
 * looked at a denial.
 */
export function countDeniedStates(jsonLines, origin, predicate) {
  const wanted = new URL(origin).origin;
  return parseStates(jsonLines).filter((state) => {
    const url = webUrl(state);
    if (url?.origin !== wanted || !predicate(url.pathname)) return false;
    return showedDenial(state);
  }).length;
}

/**
 * On-origin states where the route guard excused content left over from a
 * permitted page (signedInCarryOver.ts), so that no excuse is silent.
 */
export function countCarriedOverStates(jsonLines, origin) {
  const wanted = new URL(origin).origin;
  return parseStates(jsonLines).filter(
    (state) =>
      webUrl(state)?.origin === wanted &&
      snapshotValue(state, "deniedFacts")?.carriedContent > 0,
  ).length;
}

/** Distinct on-origin pathnames where a settled state showed the denial. */
export function deniedPaths(jsonLines, origin) {
  const wanted = new URL(origin).origin;
  const paths = new Set();
  for (const state of parseStates(jsonLines)) {
    const url = webUrl(state);
    if (url?.origin === wanted && showedDenial(state)) {
      paths.add(url.pathname);
    }
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

/**
 * On-origin states on a path satisfying `predicate` whose `dealFacts` snapshot
 * (the spec's extractor of that name) satisfies `test`. A deal URL alone is not
 * proof a deal rendered: a not-found page or an endless loader has the same URL.
 */
export function countDealStates(jsonLines, origin, predicate, test) {
  const wanted = new URL(origin).origin;
  return parseStates(jsonLines).filter((state) => {
    const url = webUrl(state);
    if (url?.origin !== wanted || !predicate(url.pathname)) return false;
    const facts = snapshotValue(state, "dealFacts");
    return facts !== undefined && facts !== null && test(facts);
  }).length;
}

/** Names of violated properties. Bombadil 0.8.0 nests them under metadata.violations. */
export function violatedNames(jsonLines) {
  const names = new Set();
  for (const state of parseStates(jsonLines)) {
    for (const v of state.metadata?.violations ?? state.violations ?? []) {
      names.add(String(v.name ?? v.property ?? JSON.stringify(v)));
    }
  }
  return [...names];
}

/**
 * Distinct pathnames the trace visited (metadata.state.url, query and hash
 * dropped). With `origin`, only states on that origin count: an error page
 * (chrome-error://) or an off-origin URL is not the app.
 */
export function visitedPaths(jsonLines, origin) {
  const wanted = origin === undefined ? undefined : new URL(origin).origin;
  const paths = new Set();
  for (const state of parseStates(jsonLines)) {
    const url = webUrl(state);
    if (url !== undefined && (wanted === undefined || url.origin === wanted)) {
      paths.add(url.pathname);
    }
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}
