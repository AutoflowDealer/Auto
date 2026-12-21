// SCRUM-1177: unit tests of the click-safety and origin rules (signedInSafety.ts).
import { describe, expect, it } from "vitest";
import {
  CLERK_OVERLAY_SELECTOR,
  clerkFrontendOrigin,
  isClerkFingerprint,
  leavesSignedInSafeArea,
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
