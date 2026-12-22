// SCRUM-1177: what a signed-in explorer may click and which origins it may visit.
// Split from signedInRules.ts (source-line limit). Pure and erasable TypeScript,
// imported by bombadil/signed-in-surface.spec.ts and unit-tested in
// signedInSafety.test.ts.
import { isSameOrigin } from "./publicRoutes.ts";
import { leavesSafeArea } from "./surfaceRules.ts";

// --- origins --------------------------------------------------------------------

// A Clerk DEVELOPMENT instance refreshes the 60-second __session cookie on a full
// page load by a redirect through its frontend API host and back (the handshake).
// Exactly ONE other origin may appear: this instance's Clerk frontend host,
// derived from the publishable key, and only over https.

/**
 * The https origin of the Clerk frontend API a publishable key names, or null.
 * The key is `pk_test_` or `pk_live_` followed by base64 of `<host>$`.
 */
export function clerkFrontendOrigin(publishableKey: unknown): string | null {
  if (typeof publishableKey !== "string") return null;
  const match = /^pk_(?:test|live)_([A-Za-z0-9+/_-]+={0,2})$/.exec(
    publishableKey.trim(),
  );
  if (match === null) return null;
  let decoded: string;
  try {
    decoded = atob(match[1].replaceAll("-", "+").replaceAll("_", "/"));
  } catch {
    return null;
  }
  if (!decoded.endsWith("$")) return null;
  const host = decoded.slice(0, -1).toLowerCase();
  const valid = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host);
  return valid ? `https://${host}` : null;
}

/**
 * True when `origin` is the app's own origin or exactly `clerkOrigin` (the
 * handshake host of this Clerk instance). Without a `clerkOrigin` only the app
 * origin passes.
 */
export function staysOnAppOrigin(
  origin: string,
  appOrigin: string,
  clerkOrigin: string | null = null,
): boolean {
  if (origin === "") return false;
  return (
    isSameOrigin(origin, appOrigin) ||
    (clerkOrigin !== null && origin.toLowerCase() === clerkOrigin)
  );
}

// --- safe actions ---------------------------------------------------------------

// The organisation switcher (components/layout/OrgSwitcher.tsx) is on every
// signed-in page: creating an organisation makes the seat its OWNER and moves
// the run there, and renaming writes to the shared one. "Create" and "Save
// Changes" alone stay allowed, so an open switcher menu or dialog is recognised
// by these words (readRestrictedUiOpen). No \b: the menu's text is joined.
const ORGANISATION_CONTROLS: readonly RegExp[] = [
  /add organi[sz]ation|rename current|(create|rename) organi[sz]ation/i,
  /[إا]ضافة\s*مؤسسة|إنشاء\s*مؤسسة|إعادة\s*التسمية|إعادة\s*تسمية\s*المؤسسة/,
];

// A label is dangerous when ANY of these matches. One small pattern per family
// keeps each readable (SonarSource S5843); signedInSafety.test.ts spells out
// every branch.
const DANGEROUS_LABELS: readonly RegExp[] = [
  // English, matched as whole words.
  /\b(sign[ -]?out|log[ -]?out|check[ -]?out)\b/i,
  /\b(user (menu|button|profile)|account settings|organi[sz]ation profile)\b/i,
  /\b(add|manage|switch) (my |an? |another )?(account|organi[sz]ation)s?\b/i,
  /\b(delete|remove|close|leave) (my |the )?(account|organi[sz]ation|dealership)\b/i,
  /\b(billing|subscribe|subscription|upgrade|payment method)\b/i,
  // Arabic. \b does not work for Arabic letters, so these have no boundaries.
  /تسجيل\s*(ال)?خروج|تبديل\s*(ال)?حساب|قائمة\s*(ال)?مستخدم/,
  /حذف\s*(ال)?(حساب|منظمة|مؤسسة|وكالة|معرض)/,
  /إدارة\s*(ال)?(حساب|منظمة|مؤسسة)/,
  /[إا]ضافة\s*حساب/,
  /الفوترة|الاشتراك|الترقية|تواصل\s*للترقية/,
  ...ORGANISATION_CONTROLS,
];
// `team` changes members, roles and permissions, the seat's own among them.
const DANGEROUS_PATH =
  /(^|\/)(team|billing|checkout|subscription|organization-profile|user-profile|user)(\/|\?|#|$)/i;

// --- staying the attested seat ---------------------------------------------------

// A Convex document id: what the [orgId] route segment holds. No route name of
// the app is this long.
const CONVEX_ID = /^[a-z0-9]{30,40}$/;

const segments = (pathname: string): string[] =>
  pathname.split("/").filter((part) => part !== "");

/** True when the path is inside an organisation other than the attested one. */
export function leavesAttestedOrganisation(
  pathname: string,
  orgId: string,
): boolean {
  const [first] = segments(pathname);
  return first !== undefined && first !== orgId && CONVEX_ID.test(first);
}

/**
 * True on the pages whose controls change the seat's own membership, role,
 * permissions or subscription, which would invalidate the attested role mid-run.
 */
export function mayChangeOwnAccess(pathname: string): boolean {
  const [, page, sub] = segments(pathname);
  return page === "team" || (page === "settings" && sub === "billing");
}

/**
 * Clerk's own UI (user button popover, modals) edits the SHARED dev Clerk user
 * E2E_APPROVER_USER, which is not disposable. Its elements carry `cl-` class names
 * (`.cl-rootBox`, `.cl-userButtonPopoverCard`, `.cl-modalContent`, ...).
 */
export const CLERK_OVERLAY_SELECTOR = [
  ".cl-userButtonPopoverCard",
  ".cl-userButtonPopoverActions",
  ".cl-organizationSwitcherPopoverCard",
  ".cl-modalBackdrop",
  ".cl-modalContent",
  ".cl-userProfile-root",
  ".cl-organizationProfile-root",
].join(", ");

interface ExistsQuery {
  querySelector(selector: string): unknown;
}

/**
 * True while a Clerk popover or modal is open. A click fingerprint exposes no
 * class names (testId, id, role, name, tag, href, text, structuralPath only), so
 * "inside Clerk's UI" cannot be read per click; instead NO click is allowed in a
 * state where a Clerk overlay is open, and the run leaves the page instead.
 */
export function readClerkUiOpen(document: ExistsQuery): boolean {
  return document.querySelector(CLERK_OVERLAY_SELECTOR) !== null;
}

interface AllQuery {
  querySelectorAll(selector: string): Iterable<{ textContent: string | null }>;
}

/**
 * True while an open menu or dialog holds an organisation control. Its other
 * items (switch organisation, "Create", "Save Changes") carry ordinary labels,
 * so, as with a Clerk overlay, nothing is allowed until the run has left.
 */
export function readRestrictedUiOpen(document: AllQuery): boolean {
  const open = document.querySelectorAll(
    '[role="menu"], [role="dialog"], [role="alertdialog"]',
  );
  return Array.from(open).some((element) =>
    ORGANISATION_CONTROLS.some((pattern) =>
      pattern.test(element.textContent ?? ""),
    ),
  );
}

const CLERK_CLASS = /(^|[\s.#>[_"'=-])cl-[A-Za-z]/;

/** True when a click fingerprint names Clerk's UI (a `cl-` class or id in any field that can carry one). */
export function isClerkFingerprint(fingerprint: {
  testId?: string | null;
  id?: string | null;
  role?: string | null;
  structuralPath?: string | null;
}): boolean {
  return [
    fingerprint.testId,
    fingerprint.id,
    fingerprint.role,
    fingerprint.structuralPath,
  ].some((value) => typeof value === "string" && CLERK_CLASS.test(value));
}

/** The explorer's click filter, over what a click fingerprint carries. */
export function allowsSignedInClick(
  fingerprint: {
    href?: string | null;
    textContent?: string | null;
    accessibleName?: string | null;
    testId?: string | null;
    id?: string | null;
    role?: string | null;
    structuralPath?: string | null;
  },
  origin: string,
): boolean {
  if (isClerkFingerprint(fingerprint)) return false;
  return !leavesSignedInSafeArea(
    fingerprint.href ?? null,
    `${fingerprint.textContent ?? ""} ${fingerprint.accessibleName ?? ""}`,
    origin,
  );
}

/**
 * True when clicking would leave the safe area of a SIGNED-IN session: everything
 * the signed-out rule refuses (Clerk pages, auth labels, other origins) plus
 * sign out, account and organisation management, deleting an account or
 * organisation, billing and checkout, by label (English and Arabic) or by path.
 */
export function leavesSignedInSafeArea(
  href: string | null,
  label: string,
  origin: string,
): boolean {
  if (leavesSafeArea(href, label, origin)) return true;
  if (DANGEROUS_LABELS.some((pattern) => pattern.test(label))) return true;
  if (href === null) return false;
  const path = href
    .replaceAll(/[\t\n\r]/g, "")
    .trim()
    .replaceAll("\\", "/")
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i, "");
  return DANGEROUS_PATH.test(path);
}
