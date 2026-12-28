import type { ReactElement } from "react";
import { act, fireEvent, render, within } from "@testing-library/react";
import { NavigationGuardProvider } from "nextjs-nav-guard";
import { SupplierDetailClient } from "@/app/(dashboard)/[orgId]/suppliers/[supplierId]/client";
import SupplierBalancesPage from "@/app/(dashboard)/[orgId]/suppliers/balances/page";
import { SuppliersClient } from "@/app/(dashboard)/[orgId]/suppliers/client";
import { RoleGuard } from "@/components/auth/RoleGuard";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { forget } from "./suppliersServer";

/** A page inside its guard, over the server of `suppliersServer`. */
function open(page: () => ReactElement) {
  const whole = () => (
    <OrgProvider>
      <LanguageProvider>
        <NavigationGuardProvider>
          <RoleGuard permissions={["view:finance"]}>{page()}</RoleGuard>
        </NavigationGuardProvider>
      </LanguageProvider>
    </OrgProvider>
  );
  const view = render(whole());
  const again = () => view.rerender(whole());
  return {
    ...view,
    again,
    /** The server says something else now, and the page hears it. */
    changed: (change: () => void) =>
      act(() => {
        change();
        forget();
        again();
      }),
  };
}

export const openList = () => open(() => <SuppliersClient />);
/** The address that notices about due amounts link to. */
export const openBalances = () => open(() => <SupplierBalancesPage />);
export function openSupplier(supplierId = "bloom") {
  let shown = supplierId;
  const view = open(() => <SupplierDetailClient supplierId={shown} />);
  return {
    ...view,
    /** Another supplier's address. */
    goTo: (to: string) => {
      shown = to;
      view.again();
    },
  };
}

/** What the page says, without the marks that keep a number or a name in its own direction, and with plain spaces. */
export const textOf = (element: Element | null) => (element?.textContent ?? "").replace(/[\u2066-\u2069]/g, "").replace(/\s/g, " ");
export const text = () => textOf(document.body);
/** The panel at the top, or nothing while it waits for an answer. */
export const leadOfList = () => textOf(document.getElementById("suppliers-now")?.closest("section") ?? null);
export const leadOfSupplier = () => textOf(document.getElementById("supplier-now")?.closest("section") ?? null);

const rowNamed = (title: string) =>
  [...document.querySelectorAll("details")].find((one) => one.querySelector("summary > span > span")?.textContent === title);
/** Opens one of the closed rows and returns it. */
export function openRow(title: string): HTMLElement {
  const row = rowNamed(title);
  if (!row) throw new Error(`No row ${title}`);
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return row;
}
export const linkTo = (name: string | RegExp, place: HTMLElement = document.body) =>
  within(place).queryByRole("link", { name })?.getAttribute("href");
