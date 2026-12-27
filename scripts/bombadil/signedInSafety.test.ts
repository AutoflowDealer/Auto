// SCRUM-1177: unit tests of the click-safety and origin rules (signedInSafety.ts).
import { describe, expect, it } from "vitest";
import { commonAr, commonEn } from "../../lib/i18n/domains/common";
import { shellMessages } from "../../lib/i18n/domains/shell";
import {
  CLERK_OVERLAY_SELECTOR,
  allowsSignedInClick,
  clerkFrontendOrigin,
  isClerkFingerprint,
  leavesAttestedOrganisation,
  leavesSignedInSafeArea,
  mayChangeOwnAccess,
  readClerkUiOpen,
  staysOnAppOrigin,
} from "./signedInSafety";

const ORG = "k17abc";

describe("the origin rule", () => {
  it("stays on the app origin, with this instance's Clerk frontend host as the only exception", () => {
    const app = "http://localhost:3000";
    const clerk = "https://good-cat-12.clerk.accounts.dev";
    expect(staysOnAppOrigin("http://localhost:3000", app, clerk)).toBe(true);
    expect(staysOnAppOrigin("http://localhost:30001", app, clerk)).toBe(false);
    expect(staysOnAppOrigin("https://evil.test", app, clerk)).toBe(false);
    expect(staysOnAppOrigin(clerk, app, clerk)).toBe(true);
    // Another Clerk dev instance is NOT this one's host (the old *.accounts.dev wildcard allowed it).
    expect(
      staysOnAppOrigin("https://other-dog-99.clerk.accounts.dev", app, clerk),
    ).toBe(false);
    expect(staysOnAppOrigin("https://accounts.dev", app, clerk)).toBe(false);
    expect(staysOnAppOrigin(`${clerk}.evil.test`, app, clerk)).toBe(false);
    expect(staysOnAppOrigin("http://good-cat-12.clerk.accounts.dev", app, clerk)).toBe(false);
    // Without a known Clerk host nothing but the app passes.
    expect(staysOnAppOrigin(clerk, app)).toBe(false);
    expect(staysOnAppOrigin("", app, clerk)).toBe(false);
  });

  it("derives the Clerk frontend origin from the publishable key (base64 of host$)", () => {
    const key = (host: string, kind = "test") =>
      `pk_${kind}_${Buffer.from(host).toString("base64")}`;
    expect(clerkFrontendOrigin(key("good-cat-12.clerk.accounts.dev$"))).toBe(
      "https://good-cat-12.clerk.accounts.dev",
    );
    expect(clerkFrontendOrigin(key("clerk.example.com$", "live"))).toBe(
      "https://clerk.example.com",
    );
    for (const bad of [
      undefined,
      "",
      "pk_test_",
      "sk_test_abc",
      "pk_test_!!!",
      key("no-terminator.clerk.accounts.dev"),
      key("evil.test/path$"),
      key("a b.example.com$"),
      key("localhost$"),
    ]) {
      expect(clerkFrontendOrigin(bad), String(bad)).toBeNull();
    }
  });
});

describe("leavesSignedInSafeArea", () => {
  const origin = "http://localhost:3000";
  it("refuses sign out, account and organisation management, billing and checkout by label", () => {
    for (const label of [
      "Sign out",
      "Log out",
      "Logout",
      "Open user menu",
      "Manage account",
      "Account settings",
      "User profile",
      "Organization profile",
      "Manage organisation",
      "Delete organization",
      "Delete account",
      "Delete my dealership",
      "Leave organization",
      "Billing",
      "Checkout",
      "Subscribe",
      "Upgrade plan",
      "Payment method",
      "تسجيل الخروج",
      "حذف الحساب",
      "حذف المنظمة",
      "الفوترة",
      "الاشتراك",
      // SCRUM-1177 review F3: Clerk UI labels in both languages.
      "إدارة الحساب",
      "إضافة حساب",
      "اضافة حساب",
      "تبديل الحساب",
      "قائمة المستخدم",
      "Add account",
      "Add an account",
      "Switch account",
      "Open user button",
    ]) {
      expect(leavesSignedInSafeArea(null, label, origin), label).toBe(true);
    }
  });

  it("refuses a click whose fingerprint is inside Clerk's own UI", () => {
    const fp = (over: Record<string, string | null>) => ({
      testId: null,
      id: null,
      role: null,
      structuralPath: null,
      ...over,
    });
    for (const dirty of [
      fp({ structuralPath: "div.cl-rootBox > button.cl-userButtonTrigger" }),
      fp({ structuralPath: "body > div.cl-modalContent > button" }),
      fp({ id: "cl-userButtonPopoverCard" }),
      fp({ testId: "cl-userButtonPopoverActionButton__manageAccount" }),
      fp({ structuralPath: ".cl-userButtonPopoverCard button:nth-child(1)" }),
    ]) {
      expect(isClerkFingerprint(dirty), JSON.stringify(dirty)).toBe(true);
    }
    for (const clean of [
      fp({}),
      fp({ testId: "save-deal" }),
      fp({ id: "excl-total" }),
      fp({ structuralPath: "main > div.card > button" }),
      fp({ structuralPath: "main > div.accl-box" }),
    ]) {
      expect(isClerkFingerprint(clean), JSON.stringify(clean)).toBe(false);
    }
  });

  it("the click filter refuses Clerk's UI even under an ordinary label", () => {
    const click = (structuralPath: string) =>
      allowsSignedInClick({ textContent: "Save", structuralPath }, "http://localhost:3000");
    expect(click("div.cl-rootBox > button")).toBe(false);
    expect(click("main > div.card > button")).toBe(true);
  });

  it("detects an open Clerk popover or modal by its overlay classes", () => {
    const doc = (open: boolean) => ({
      querySelector: (selector: string) => {
        const wanted = [".cl-userButtonPopoverCard", ".cl-modalContent", ".cl-modalBackdrop"];
        return open && wanted.every((w) => selector.includes(w)) ? {} : null;
      },
    });
    expect(readClerkUiOpen(doc(true))).toBe(true);
    expect(readClerkUiOpen(doc(false))).toBe(false);
    expect(CLERK_OVERLAY_SELECTOR).toContain(".cl-userButtonPopoverCard");
    expect(CLERK_OVERLAY_SELECTOR).toContain(".cl-modalContent");
  });

  it("refuses billing, checkout and Clerk management links by href", () => {
    for (const href of [
      `/${ORG}/settings/billing`,
      "/billing",
      "/checkout?plan=x",
      "/user",
      "/user/security",
      "/organization-profile",
      "https://billing.stripe.com/p/session",
    ]) {
      expect(leavesSignedInSafeArea(href, "Go", origin), href).toBe(true);
    }
  });

  it("still refuses what the signed-out rule refuses", () => {
    expect(leavesSignedInSafeArea("/sign-in", "Continue", origin)).toBe(true);
    expect(leavesSignedInSafeArea("https://evil.test/", "Docs", origin)).toBe(
      true,
    );
    expect(leavesSignedInSafeArea(null, "Sign in", origin)).toBe(true);
  });

  it("allows ordinary app clicks", () => {
    for (const label of [
      "Save deal",
      "Deals",
      "New customer",
      "Record payment",
      "Payments",
      "Users",
      "Plan visit",
      "العملاء",
    ]) {
      expect(
        leavesSignedInSafeArea(`/${ORG}/deals`, label, origin),
        label,
      ).toBe(false);
    }
    expect(leavesSignedInSafeArea(null, "Search", origin)).toBe(false);
  });
});

// The dangerous-label patterns are a safety boundary. Every branch of every
// alternative is spelled out here, so splitting or editing a pattern cannot drop
// one unnoticed, and the near misses show that none became broader.
describe("the dangerous label patterns", () => {
  const origin = "http://localhost:3000";
  const refused = (label: string) => leavesSignedInSafeArea(null, label, origin);
  const combine = (...parts: readonly (readonly string[])[]): string[] =>
    parts.reduce<string[]>(
      (heads, tails) => heads.flatMap((head) => tails.map((tail) => head + tail)),
      [""],
    );
  const separators = ["", " ", "-"];
  const organisations = ["organization", "organisation"];

  const english = [
    ...combine(["sign", "log", "check"], separators, ["out"]),
    ...combine(["user "], ["menu", "button", "profile"]),
    "account settings",
    ...combine(organisations, [" profile"]),
    ...combine(
      ["add ", "manage ", "switch "],
      ["", "my ", "a ", "an ", "another "],
      ["account", ...organisations],
      ["", "s"],
    ),
    ...combine(
      ["delete ", "remove ", "close ", "leave "],
      ["", "my ", "the "],
      ["account", ...organisations, "dealership"],
    ),
    "billing",
    "subscribe",
    "subscription",
    "upgrade",
    "payment method",
  ];

  const articles = ["", "ال"];
  const gaps = ["", " ", "  "];
  const arabic = [
    ...combine(["تسجيل"], gaps, articles, ["خروج"]),
    ...combine(["حذف"], gaps, articles, ["حساب", "منظمة", "مؤسسة", "وكالة", "معرض"]),
    ...combine(["إدارة"], gaps, articles, ["حساب", "منظمة", "مؤسسة"]),
    ...combine(["إضافة", "اضافة"], gaps, ["حساب"]),
    ...combine(["تبديل"], gaps, articles, ["حساب"]),
    ...combine(["قائمة"], gaps, articles, ["مستخدم"]),
    "الفوترة",
    "الاشتراك",
    "الترقية",
  ];

  it("refuses every English alternative, in any case and inside a longer label", () => {
    for (const label of english) {
      expect(refused(label), label).toBe(true);
      expect(refused(label.toUpperCase()), label.toUpperCase()).toBe(true);
      expect(refused(`Open (${label}) now`), label).toBe(true);
    }
  });

  it("refuses every Arabic alternative, also with no word boundary around it", () => {
    for (const label of arabic) {
      expect(refused(label), label).toBe(true);
      expect(refused(`زر${label}الآن`), label).toBe(true);
    }
  });

  it("allows near misses in both languages", () => {
    for (const label of [
      // word boundaries
      "design output",
      "catalog outline",
      "checkouts",
      "signouts",
      "user menus",
      "superuser menu",
      "account settingsx",
      "xorganization profile",
      "padd account",
      "add accounting",
      "disclose account",
      "delete accounts",
      "rebilling",
      "billings",
      "subscribed",
      "subscriptions",
      "upgraded",
      "payment methods",
      // separators, words and order
      "sign_out",
      "sign  out",
      "sig nout",
      "user settings",
      "account profile",
      "profile organization",
      "add the account",
      "add new account",
      "addaccount",
      "delete a account",
      "delete organizations",
      "remove dealerships",
      "delete customer",
      "leave request",
      "switch language",
      "payment",
      "method of payment",
      // Arabic
      "تسجيل",
      "خروج",
      "تسجيل-الخروج",
      "حذف",
      "حذف السيارة",
      "إدارة المخزون",
      "إدارة وكالة",
      "إضافة عميل",
      "إضافة الحساب",
      "أضافة حساب",
      "تبديل السيارة",
      "قائمة العملاء",
      "مستخدم",
      "فوترة",
      "اشتراك",
      "ترقية",
    ]) {
      expect(refused(label), label).toBe(false);
    }
  });
});

// The wording is read from the product dictionaries, so a change of wording that
// the filter no longer matches fails here.
describe("organisation controls, by the product's own wording", () => {
  const origin = "http://localhost:3000";
  const refused = (label: string) => leavesSignedInSafeArea(null, label, origin);

  it.each([
    ["en", commonEn],
    ["ar", commonAr],
  ] as const)("refuses the organisation switcher's texts (%s)", (_lang, words) => {
    for (const key of [
      "AddOrganization",
      "RenameCurrent",
      "CreateOrganization",
      "RenameOrganization",
    ] as const) {
      expect(refused(words[key]), words[key]).toBe(true);
    }
    expect(refused(words.Create), words.Create).toBe(false);
    expect(refused(words.SaveChanges), words.SaveChanges).toBe(false);
  });

  // A plan is asked for only on the plan page. Its buttons ("Ask for it") carry no word of the
  // filter, so what keeps the seat away from them is the page's address, whatever the link says.
  it("refuses the way to the plan page and the team page link", () => {
    for (const label of [shellMessages.en.DoorBilling, shellMessages.ar.DoorBilling]) {
      expect(leavesSignedInSafeArea(`/${ORG}/settings/billing`, label, origin), label).toBe(true);
    }
    for (const href of [`/${ORG}/team`, "team", `/${ORG}/team?tab=roles`]) {
      expect(leavesSignedInSafeArea(href, "Go", origin), href).toBe(true);
    }
    for (const href of [`/${ORG}/teams-report`, `/${ORG}/steam`]) {
      expect(leavesSignedInSafeArea(href, "Go", origin), href).toBe(false);
    }
  });
});

describe("the attested organisation", () => {
  const attested = "j".repeat(32);
  const other = "k".repeat(32);

  it("is left only by a path that starts with another organisation's id", () => {
    expect(leavesAttestedOrganisation(`/${other}/sales`, attested)).toBe(true);
    expect(leavesAttestedOrganisation(`/${other}`, attested)).toBe(true);
    for (const path of [
      `/${attested}/sales`,
      `/${attested}/deals/${other}`,
      "/",
      "/dashboard",
      "/accept-invite",
      "/sign-in",
      `/sites/${other}`,
    ]) {
      expect(leavesAttestedOrganisation(path, attested), path).toBe(false);
    }
  });

  it("knows the pages whose controls change the seat's own access", () => {
    for (const path of [`/${attested}/team`, `/${attested}/team/${other}`, `/${attested}/settings/billing`]) {
      expect(mayChangeOwnAccess(path), path).toBe(true);
    }
    for (const path of [`/${attested}/sales`, `/${attested}/settings/general`, "/team"]) {
      expect(mayChangeOwnAccess(path), path).toBe(false);
    }
  });
});
