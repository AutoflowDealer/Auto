/** The dues page through its real address, and what it says. Test-only. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { forget } from "./duesServer";

/** One accounting page through its real address, with its guard. */
export async function openPart(part = "dues") {
  const page = await AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part }) });
  const whole = () => (
    <OrgProvider>
      <LanguageProvider>
        <main>{page}</main>
      </LanguageProvider>
    </OrgProvider>
  );
  const view = render(whole());
  // Its code is loaded after the page around it.
  await waitFor(
    () => {
      const painted = words(document.querySelector(`[data-accounting-page="${part}"]`));
      if (!painted || painted === "Loading") throw new Error("The page is still loading");
    },
    { timeout: 20_000 },
  );
  return {
    ...view,
    /** The server says something else now, and the page hears it. */
    changed: (change: () => void) =>
      act(() => {
        change();
        forget();
        view.rerender(whole());
      }),
  };
}

/** What an element says, without the marks that keep a number in its own direction, and with plain spaces. */
export const words = (element: Element | null) => (element?.textContent ?? "").replace(/[\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
export const now = () => document.getElementById("dues-status")?.closest("section") ?? null;
export const headline = () => words(document.getElementById("dues-status"));

export function rowOf(title: string): HTMLDetailsElement {
  const row = [...document.querySelectorAll("details")].find((one) => words(one.querySelector("summary > span > span")) === title);
  if (!row) throw new Error(`No row ${title}`);
  return row;
}
export const names = () =>
  [...document.querySelectorAll('[id^="owes-"] summary > span > span:first-child')].map((name) => words(name));
/** The browser says that a row was opened. jsdom does not do it by itself. */
export const told = (row: HTMLElement) => fireEvent(row, new Event("toggle"));
export function openRow(title: string): HTMLElement {
  const row = rowOf(title);
  row.open = true;
  told(row);
  return row;
}
/** One debt's line inside a row. */
export const debtIn = (row: HTMLElement, title: string) =>
  within(row).getAllByRole("listitem").find((line) => words(line).startsWith(title))!;
export const press = (place: HTMLElement, name: string | RegExp) => fireEvent.click(within(place).getByRole("button", { name }));
export const openWindow = async (place: HTMLElement, name: string | RegExp) => {
  press(place, name);
  return screen.findByRole("dialog");
};
export const windowGone = () => waitFor(() => { if (screen.queryByRole("dialog")) throw new Error("The window is still open"); });
