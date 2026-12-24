// SCRUM-1177: Bombadil specification for the SIGNED-IN surface of AutoFlow, one
// role per run. It sees the rendered page only: it cannot read the ledger or any
// backend state, so nothing here certifies money; see bombadil/README.md.
//
// Only the Bombadil wiring lives here. The rules are in
// scripts/bombadil/signedInRules.ts and surfaceRules.ts, where unit tests and
// coverage can reach them. The role, organisation and origin reach this file
// through a small generated wrapper (scripts/bombadil/signedInRunner.mjs), which
// sets a global before this module loads; Bombadil 0.8.0 has no spec parameters.
//
// Docs: https://antithesishq.github.io/bombadil/browser/ (could not be fetched
// while writing this; the 0.8.0 types in node_modules and `--help` were used).
import { always, eventually } from "@antithesishq/bombadil";
import { isAction } from "@antithesishq/bombadil/actions";
import {
  actions,
  extract,
  registerCustomAction,
  weighted,
} from "@antithesishq/bombadil/browser";
import {
  back,
  clicks,
  forward,
  inputs,
  navigation,
  reload,
  scroll,
  waitOnce,
} from "@antithesishq/bombadil/browser/defaults/actions";
import {
  hasBrokenValueText,
  htmlDirectionMatchesLanguage as directionMatchesLanguage,
} from "../scripts/bombadil/surfaceRules.ts";
import {
  deniedScreenIsClean,
  forbiddenMoney,
  guardedScreenHoldsNoContent,
  expectsNetProfitFigure,
  addressKind,
  pathGuardedAgainst,
  readDealFacts,
  readDeniedFacts,
  readMoneyFacts,
  readSignedInConfig,
  sessionIsLost,
} from "../scripts/bombadil/signedInRules.ts";
import { readCarriedContent } from "../scripts/bombadil/signedInCarryOver.ts";
import {
  actionMix,
  explorationPhase,
  readPageSettled,
} from "../scripts/bombadil/signedInExploration.ts";
import {
  allowsSignedInClick,
  leavesAttestedOrganisation,
  mayChangeOwnAccess,
  readClerkUiOpen,
  readRestrictedUiOpen,
  staysOnAppOrigin as onAppOrigin,
} from "../scripts/bombadil/signedInSafety.ts";

// Protects: no role's browser crashes on any screen it can reach.
export {
  noUncaughtExceptions,
  noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";
// Protects: signed-in screens load without console errors or HTTP error
// responses. No allowlist: noise found later is a follow-up with a recorded reason.
export {
  noConsoleErrors,
  noHttpErrorCodes,
} from "@antithesishq/bombadil/browser/defaults/properties";

const config = readSignedInConfig(globalThis);

// --- page state read inside the browser on every explored state -------------

const html = extract((state) => ({
  lang: state.document.documentElement.getAttribute("lang") ?? "",
  dir: state.document.documentElement.getAttribute("dir") ?? "",
}));
const pathname = extract((state) => state.window.location.pathname);
const origin = extract((state) => state.window.location.origin);
const moneyFacts = extract((state) => readMoneyFacts(state.document));
// Leftover content is read in the same call as the facts, from the same DOM.
const deniedFacts = extract((state) => ({
  ...readDeniedFacts(state.document),
  carriedContent:
    config === null
      ? 0
      : // Bombadil types it as a bare Window; it is the page's global object.
        readCarriedContent(state.window as Window & typeof globalThis, (path) =>
          addressKind(config.role, path, config.orgId),
        ),
}));
// Positive control for the money rule: the runner counts states where the deal
// workspace really rendered (and showed a net profit figure), not just deal URLs.
const dealFacts = extract((state) => readDealFacts(state.document));
// Whether this page has had the time to render (see readPageSettled). The runner
// counts a screen as explored only from states where it had.
const pageSettled = extract((state) =>
  readPageSettled(state.window, state.document),
);
// A Clerk popover or modal is open: clicks there could edit the shared Clerk user.
const clerkUiOpen = extract((state) => readClerkUiOpen(state.document));
// The organisation menu or dialog is open (create, rename or switch).
const orgUiOpen = extract((state) => readRestrictedUiOpen(state.document));
// Computed in the page so a long body is not copied into every state.
const brokenValueText = extract((state) =>
  hasBrokenValueText(state.document.body?.innerText ?? ""),
);

// --- properties --------------------------------------------------------------

// Protects: the run was started by the runner with a role. Without one every
// role property would pass vacuously, so this one fails instead.
export const runWasConfigured = always(() => config !== null);
// Protects: Arabic is right-to-left and English left-to-right on every screen.
export const htmlDirectionMatchesLanguage = always(() =>
  directionMatchesLanguage(html.current.lang, html.current.dir),
);
// Protects: truthful screens; a missing value must never render as a literal
// "NaN", "undefined" or "[object Object]" where a number or text belongs.
export const noBrokenValueText = always(() => !brokenValueText.current);
// Protects: a signed-in session is never dropped to the Clerk sign-in or
// sign-up page while a role explores.
export const sessionNeverLost = always(() => !sessionIsLost(pathname.current));
// Protects: the browser stays on the app. Only the Clerk development handshake
// host (it refreshes the 60-second session cookie) may appear besides it.
export const staysOnAppOrigin = always(
  () =>
    config !== null &&
    onAppOrigin(origin.current ?? "", config.origin, config.clerkOrigin),
);
// Protects: the run stays in the organisation whose seat was attested. Elsewhere
// the role and the route guards it was checked against do not apply.
const inForeignOrg = () =>
  config !== null && leavesAttestedOrganisation(pathname.current, config.orgId);
export const staysInAttestedOrganisation = always(() => !inForeignOrg());
// Protects: permission rule for deal money. A role without view:cost_price sees
// no cost basis and no net profit figure; one without view:commissions sees no
// commissions row (list and gating checked in signedInRules.ts MONEY_RULES).
export const roleNeverSeesForbiddenMoney = always(
  () =>
    config === null || forbiddenMoney(config.role, moneyFacts.current).length === 0,
);
// Protects: a net profit FIGURE appears on a loaded deal only for a role holding
// view:finance and view:cost_price. Also gives the runner its positive control:
// the `dealFacts` snapshot says whether the deal workspace really rendered.
export const netProfitFigureOnlyForPermittedRoles = always(
  () =>
    config === null ||
    dealFacts.current.netProfitFigures === 0 ||
    expectsNetProfitFigure(config.role),
);
// Protects: route guards. A screen the role may not open holds none of its
// content in any state (content left over from the permitted page before it is
// not its own, for a few seconds: signedInCarryOver.ts), and shows "Access Not
// Allowed" within 10 seconds (the
// loading frame before the membership resolves) unless the run has left that
// screen by then. Leaving counts as satisfied, so a guard that never shows the
// denial is only caught while the run stays on the screen; the per-role probe
// entries in the runner start there to make that likely.
const guarded = () =>
  config !== null &&
  pathGuardedAgainst(config.role, pathname.current, config.orgId);
export const roleRespectsRouteGuards = always(
  () =>
    !guarded() ||
    (guardedScreenHoldsNoContent(deniedFacts.current) &&
      eventually(() => deniedScreenIsClean(deniedFacts.current) || !guarded()).within(
        10,
        "seconds",
      )),
);

// --- actions -----------------------------------------------------------------

const safeClicks = clicks.filter(
  (action) =>
    !isAction(action, "Click") ||
    allowsSignedInClick(action.Click.fingerprint, origin.current ?? ""),
);
const onAuthPage = () => sessionIsLost(pathname.current);
// A page where the seat could change its own access. A guarded one holds only
// the denial, and the guard property needs the run to stay there.
const onAccessAdmin = () => mayChangeOwnAccess(pathname.current) && !guarded();
// Nothing but the escape below is allowed on a Clerk page, outside the attested
// organisation, on an access page, or while a Clerk overlay or the organisation
// menu or dialog is open (a click fingerprint cannot say what it is inside).
const offAuth = () =>
  !onAuthPage() &&
  !clerkUiOpen.current &&
  !orgUiOpen.current &&
  !inForeignOrg() &&
  !onAccessAdmin();

// On a Clerk page or another origin only `back` and the escape are allowed, at
// once. Elsewhere a page is first left alone until it has had the time to render,
// then explored with the safe defaults. A lost session is reported by
// sessionNeverLost.
const phase = () =>
  explorationPhase({
    origin: origin.current ?? "",
    appOrigin: config?.origin ?? null,
    offLimits: !offAuth(),
    settled: pageSettled.current,
  });

// Holding still: one action of this length, so a hold does not flood the trace.
// The handler runs inside the page, so the length is an argument.
const SETTLE_STEP_MS = 250;
const settle = registerCustomAction(
  "settle",
  (_document, window, ms: number) =>
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, ms);
    }),
);
const hold = actions(() => [settle(SETTLE_STEP_MS)]);

// Leaving the page is about one action in ten, so the run works on a page before
// it moves on. Bombadil weighs every export equally, hence one generator per
// phase; the weights are in actionMix.
const interact = weighted([
  [1, safeClicks],
  [1, inputs],
  [1, scroll],
  [1, waitOnce],
]);
const leave = weighted([
  [1, back],
  [1, forward],
  [1, reload],
  [1, navigation],
]);
const mix = actionMix({ interact, leave, hold });
export const settlePage = weighted(mix.settle).when(() => phase() === "settle");
export const explore = weighted(mix.explore).when(() => phase() === "explore");

export const escapeBack = back.when(() => phase() === "escape");

// Leaves a Clerk page by loading the app's own landing route, which the
// dashboard redirect resolves per role.
// The handler runs inside the page, so the target path is an argument, not a
// captured variable.
const goToLanding = registerCustomAction(
  "goToLanding",
  (_document, window, target: string) => {
    window.location.assign(target);
    return Promise.resolve();
  },
);
export const leaveAuthPage = actions(() => [
  goToLanding(config === null ? "/" : `/${config.orgId}/dashboard`),
]).when(() => phase() === "escape");
