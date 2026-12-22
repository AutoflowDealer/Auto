/**
 * SCRUM-1199: one failed commissions read must not take the deal page down.
 */
import { afterEach, describe, expect, test, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";

const fail = vi.hoisted(() => ({ on: true }));
vi.mock("convex/react", () => ({
  useQuery: () => {
    if (fail.on) throw new Error("Server Error: token expired");
    return undefined;
  },
}));
vi.mock("@/hooks/use-permissions", () => ({
  usePermissions: () => ({ isLoading: false, hasPermission: () => true }),
}));

import { DealCommissionsRow } from "./DealCommissionsRow";

afterEach(() => { cleanup(); fail.on = true; vi.restoreAllMocks(); });

const words = dictionaries as unknown as Record<"en" | "ar", Record<string, string>>;
const orgId = "org1" as never;
const row = (locale: "en" | "ar", saleId: string) => (
  <div>
    <p>rest of the deal</p>
    <DealCommissionsRow orgId={orgId} saleId={saleId as never} profitMinor={1} money={String}
      t={(key) => words[locale][key] ?? key} />
  </div>
);

describe("DealCommissionsRow when its read fails", () => {
  test.each(["en", "ar"] as const)("keeps the page and says what to do (%s)", (locale) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(row(locale, "sale1"));
    expect(screen.getByText("rest of the deal")).toBeTruthy();
    const message = words[locale].DealCommissionsLoadFailed;
    expect(message).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe(message);
    expect(screen.queryByText(/token expired/)).toBeNull();
  });

  test("another sale's row starts afresh", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { rerender } = render(row("en", "sale1"));
    expect(screen.getByRole("alert")).toBeTruthy();
    fail.on = false;
    rerender(row("en", "sale2"));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(words.en.DealCommissionsLoading)).toBeTruthy();
  });
});
