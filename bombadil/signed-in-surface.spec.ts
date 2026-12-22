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
} from "@antithesishq/bombadil/browser";
import {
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
  pathGuardedAgainst,
  readDealFacts,
  readDeniedFacts,
  readMoneyFacts,
  readSignedInConfig,
  sessionIsLost,
} from "../scripts/bombadil/signedInRules.ts";
import {
  isClerkFingerprint,
  leavesSignedInSafeArea,
  readClerkUiOpen,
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
const deniedFacts = extract((state) => readDeniedFacts(state.document));
// Positive control for the money rule: the runner counts states where the deal
// workspace really rendered (and showed a net profit figure), not just deal URLs.
const dealFacts = extract((state) => readDealFacts(state.document));
// A Clerk popover or modal is open: clicks there could edit the shared Clerk user.
const clerkUiOpen = extract((state) => readClerkUiOpen(state.document));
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
// content in any state, and shows "Access Not Allowed" within 10 seconds (the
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

const safeClicks = clicks.filter((action) => {
  if (!isAction(action, "Click")) return true;
  const { href, textContent, accessibleName } = action.Click.fingerprint;
  if (isClerkFingerprint(action.Click.fingerprint)) return false;
  return !leavesSignedInSafeArea(
    href,
    `${textContent ?? ""} ${accessibleName ?? ""}`,
    origin.current ?? "",
  );
});
const onAuthPage = () => sessionIsLost(pathname.current);
// Nothing but the escape below is allowed on a Clerk page or while a Clerk
// popover or modal is open (a click fingerprint carries no class names, so
// "inside Clerk's UI" is decided per state, not per click).
const offAuth = () => !onAuthPage() && !clerkUiOpen.current;

// On a Clerk page only `back` and the escape are allowed; everywhere else the
// safe defaults. A lost session is reported by sessionNeverLost.
export const exploreClicks = safeClicks.when(offAuth);
export const exploreInputs = inputs.when(offAuth);
export const exploreScroll = scroll.when(offAuth);
export const exploreForward = forward.when(offAuth);
export const exploreReload = reload.when(offAuth);
export const exploreNavigation = navigation.when(offAuth);
export const exploreWait = waitOnce.when(offAuth);
export { back as exploreBack } from "@antithesishq/bombadil/browser/defaults/actions";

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
]).when(() => !offAuth());
