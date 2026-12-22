// SCRUM-1178: when the signed-in explorer holds still, escapes or explores.
// Pure decisions only; the Bombadil wiring is in bombadil/signed-in-surface.spec.ts.
// The .ts extensions are needed by Bombadil's bundler.
import {
  type CountQuery,
  isDealWorkspacePath,
  readDealFacts,
} from "./signedInRules.ts";
import { staysOnAppOrigin } from "./signedInSafety.ts";

// Actions come every few tens of milliseconds, so without settling a page is left
// before its queries answer and the rules only ever see loading frames.

/** A page younger than this is still settling. */
export const MIN_PAGE_AGE_MS = 3_000;
/** A deal page that is still not ready by now is explored anyway, so a hung one cannot freeze the run. */
export const DEAL_PAGE_CEILING_MS = 20_000;

/** The parts of the page's `window` the age is read from, plus the arrival note kept on it. */
export interface PageWindow {
  location: { pathname: string };
  performance: { now(): number };
  __autoflowArrival?: { pathname: string; at: number };
}

/**
 * Whether the page on screen has had the time to render. Its age counts from the
 * first state that saw this pathname in this document: a new document has a new
 * `window`, and a client-side route change has a new pathname. A deal page is
 * also held until its header is there and its overview has stopped loading.
 */
export function readPageSettled(page: PageWindow, document: CountQuery): boolean {
  const { pathname } = page.location;
  const now = page.performance.now();
  if (page.__autoflowArrival?.pathname !== pathname) {
    page.__autoflowArrival = { pathname, at: now };
  }
  const age = now - page.__autoflowArrival.at;
  if (age < MIN_PAGE_AGE_MS) return false;
  if (!isDealWorkspacePath(pathname, pathname.split("/")[1] ?? "")) return true;
  const deal = readDealFacts(document);
  return (deal.loaded && !deal.overviewLoading) || age >= DEAL_PAGE_CEILING_MS;
}

export type Phase = "escape" | "settle" | "explore";

/**
 * What the explorer may do in a state. Leaving a page that is off limits
 * ("escape") comes first and never waits for it to settle. Any origin but the
 * app's own is off limits, the Clerk handshake host included: Bombadil keeps
 * only Back there, so holding would offer nothing. `appOrigin` is null without a
 * configuration, which the runWasConfigured property already reports.
 */
export function explorationPhase(page: {
  origin: string;
  appOrigin: string | null;
  offLimits: boolean;
  settled: boolean;
}): Phase {
  const foreign = page.appOrigin !== null && !staysOnAppOrigin(page.origin, page.appOrigin);
  if (page.offLimits || foreign) return "escape";
  return page.settled ? "explore" : "settle";
}

/**
 * The weighted branches of the two phases that stay on the page. Holding stays
 * on offer while exploring, rarely: after a Wait, `waitOnce` and `reload` refuse,
 * and a page with no control and no history then has no other action.
 */
export function actionMix<T>(branches: { interact: T; leave: T; hold: T }): {
  settle: [number, T][];
  explore: [number, T][];
} {
  return {
    settle: [[1, branches.hold]],
    explore: [
      [18, branches.interact],
      [2, branches.leave],
      [1, branches.hold],
    ],
  };
}
