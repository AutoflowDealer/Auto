/**
 * SCRUM-831 Gate B bridge: renders the MOUNTED Approvals page to markup for the
 * static visual gate (`playwright/visual/refund-approval-queue.visual.spec.ts`).
 *
 * Real page, rows and decision dialogs, real dictionaries, and the permission sets of the
 * SHIPPED default MANAGER and ACCOUNTANT templates; only Convex, Clerk and the provider
 * shells are stubbed.
 *
 * Gated on `REFUND_APPROVAL_VISUAL_FIXTURE=1`; writes only into the per-run
 * directory named by `REFUND_APPROVAL_VISUAL_FIXTURE_DIR`.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { DEFAULT_ROLE_TEMPLATES, PERMISSIONS } from "@/convex/utils/permissions";

const stubs = vi.hoisted(() => ({
  locale: "en" as "en" | "ar",
  permissions: new Set<string>(),
  answers: new Map<string, unknown>(),
  queried: new Set<string>(),
}));

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    t: (key: string) => {
      const table = dictionaries[stubs.locale] as Record<string, string>;
      return table[key] || (dictionaries.en as Record<string, string>)[key] || key;
    },
    isRtl: stubs.locale === "ar",
    locale: stubs.locale,
  }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/hooks/useCurrency", () => ({ useCurrency: () => ({ code: "JOD" }) }));
vi.mock("@/hooks/useOrgSettings", () => ({ useOrgSettings: () => ({ timezone: "Asia/Amman" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({
    isLoading: false,
    membership: { _id: "m1" },
    hasPermission: (permission: string) => stubs.permissions.has(permission),
  }),
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (reference: never) => {
    const name = getFunctionName(reference);
    if (name === "memberships:getMyMembership") return stubs.answers.get(name);
    stubs.queried.add(name);
    return stubs.answers.get(name);
  };
  return {
    useQuery: (reference: never, args: unknown) => (args === "skip" ? undefined : read(reference)),
    useQueries: (asked: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, read(query)])),
    useMutation: () => async () => null,
  };
});

import ApprovalsPage from "@/app/(dashboard)/[orgId]/approvals/page";

const ENABLED = process.env.REFUND_APPROVAL_VISUAL_FIXTURE === "1";
const DIR = process.env.REFUND_APPROVAL_VISUAL_FIXTURE_DIR ?? "";
const FEED = "approvalFeed:waiting";
const REFUNDS = "retainedCreditRefunds:listRetainedCreditRefundApprovalQueue";

const permissionsOf = (role: string): Set<string> =>
  new Set(DEFAULT_ROLE_TEMPLATES.find((template) => template.name === role)!.permissions);
const feed = (items: readonly object[], more: object = {}) => ({ items, cappedKinds: [], unreadKinds: [], ...more });

const layla = {
  kind: "REFUND", id: "r1", askedAt: Date.UTC(2026, 9, 12), askedByName: "Dana Haddad", waitsForOther: false,
  customerName: "Layla Haddad", amount: 1250, currency: "JOD",
  reason: "Customer withdrew from the purchase and asked for the cheque amount back.",
};
const omar = {
  kind: "REFUND", id: "r2", askedAt: Date.UTC(2026, 9, 13), askedByName: "Sam Khoury", waitsForOther: true,
  customerName: "Omar Nasser", amount: 300, currency: "JOD", reason: "Duplicate receipt.",
};
const REFUND_DETAILS = {
  page: [
    { _id: "r1", method: "BANK_TRANSFER", sourceChequeLabel: "Arab Bank #004512", originatingSaleStatus: "CANCELLED" },
    { _id: "r2", method: "CASH" },
  ],
};

afterEach(() => {
  cleanup();
  stubs.answers.clear();
});

describe.skipIf(!ENABLED)("refund approval visual fixtures (SCRUM-831)", () => {
  test.each(["en", "ar"] as const)("%s", async (locale) => {
    stubs.locale = locale;
    mkdirSync(DIR, { recursive: true });
    const words = dictionaries[locale] as Record<string, string>;
    const open = (permissions: Set<string>, waiting: unknown) => {
      stubs.permissions = permissions;
      stubs.answers.set("memberships:getMyMembership", { permissions: [...permissions], isSystemOwnerRole: false });
      stubs.answers.set(FEED, waiting);
      render(<ApprovalsPage />);
    };
    const shot = (name: string) => {
      writeFileSync(resolve(DIR, `${name}-${locale}.html`), document.body.innerHTML);
      cleanup();
    };
    const button = (name: string) => screen.queryByRole("button", { name });
    const approve = words.ApvOk_REFUND.replace("{amount}", `\u2068${formatMoneyDisplay(1250, "JOD", locale)}\u2069`);
    const manager = permissionsOf("MANAGER");
    expect(manager.has("view:finance")).toBe(false);
    stubs.answers.set(REFUNDS, REFUND_DETAILS);

    // The pilot: paying out is off. The request says so, and only refusing is offered.
    open(manager, feed([{ ...layla, approvalBlocked: true }, { ...omar, approvalBlocked: true }]));
    expect(screen.getByText(words.ApvOff_REFUND)).toBeTruthy();
    expect(button(approve)).toBeNull();
    shot("manager-pilot");

    open(manager, feed([{ ...layla, approvalBlocked: true }]));
    fireEvent.click(button(words.ApvRefuse)!);
    expect(screen.getByRole("dialog")).toBeTruthy();
    shot("manager-pilot-refuse");

    // The person's own request offers no decision, only that somebody else decides it.
    open(manager, feed([omar]));
    fireEvent.click(screen.getByText(words.ApvOthers));
    fireEvent.click(await screen.findByText("Omar Nasser"));
    expect(await screen.findByText("Duplicate receipt.")).toBeTruthy();
    expect(button(words.ApvRefuse)).toBeNull();
    // jsdom does not write the `open` that a press gives a <details> back into the markup of React's own.
    document.querySelectorAll("details").forEach((row) => row.setAttribute("open", ""));
    shot("manager-own");

    // Paying out is on: both answers are offered.
    open(manager, feed([layla, omar]));
    expect(button(approve)).toBeTruthy();
    shot("manager-open");

    open(manager, feed([layla]));
    fireEvent.click(button(approve)!);
    expect(screen.getByRole("dialog")).toBeTruthy();
    shot("manager-open-approve");

    open(manager, feed([]));
    expect(screen.getByText(words.ApvClear)).toBeTruthy();
    shot("manager-empty");

    open(manager, undefined);
    expect(screen.getByTestId("approvals-loading")).toBeTruthy();
    shot("manager-loading");

    // Refunds alone could not be read: the page names them, and does not say that nothing waits.
    open(manager, feed([], { unreadKinds: ["REFUND"] }));
    expect(screen.getByTestId("approvals-partial")).toBeTruthy();
    expect(screen.queryByText(words.ApvClear)).toBeNull();
    shot("manager-refunds-unread");

    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    open(manager, new Error("backend refused (server English)"));
    expect(screen.getByText(words.ApvFailed)).toBeTruthy();
    expect(screen.queryByText(words.ApvClear)).toBeNull();
    shot("manager-failed");
    quiet.mockRestore();

    // SCRUM-455: a custom approval-only role confirms "no costs" without any sales or finance read.
    stubs.queried.clear();
    open(
      new Set([PERMISSIONS.APPROVE_REQUESTS]),
      feed([{ kind: "NO_COSTS", id: "cash1", applicationId: "cash1", declarationVersion: 7, subject: "D-001042", askedAt: Date.UTC(2026, 9, 12), waitsForOther: false }]),
    );
    expect(button(words.ApvOk_NO_COSTS)).toBeTruthy();
    expect([...stubs.queried]).toEqual([FEED]);
    shot("cash-no-cost-approval-only");

    // The default ACCOUNTANT is given no refund by the server; the page says nothing about them.
    open(permissionsOf("ACCOUNTANT"), feed([]));
    expect(screen.getByText(words.ApvNoteMoney)).toBeTruthy();
    shot("accountant");
  });
});
