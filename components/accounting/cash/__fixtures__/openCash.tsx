/** The cash and drawer pages through their real addresses, and what they say. Test-only. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { forget } from "./cashServer";

/** One accounting page through its real address, with its guard. */
export async function openPart(part = "cash") {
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
    { timeout: 50_000 },
  );
  // A page can hand up what it read one step after it is first painted.
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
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
export const words = (element: Element | null | undefined) =>
  (element?.textContent ?? "").replace(/[\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
/** The page itself, without the frame around it. */
export const page = () => document.querySelector<HTMLElement>("[data-accounting-page]")!;
export const headline = (id = "cash-status") => words(document.getElementById(id));
export const panel = (id = "cash-status") => document.getElementById(id)!.closest("section")!;

function around(name: string, place: string): HTMLElement {
  const line = [...document.querySelectorAll<HTMLElement>("[data-line-name]")].find((one) => words(one) === name);
  const found = line?.closest<HTMLElement>(place);
  if (!found) throw new Error(`No line ${name}`);
  return found;
}
/** The line of a place, a transfer or a day, by its name. */
export const lineOf = (name: string) => around(name, "summary, a, div");
/** The whole item of a list that has this name, with its buttons. */
export const rowOf = (name: string) => around(name, "li");
/** Opens a closed row by its name or title. The browser says that a row was opened; jsdom does not do it by itself. */
export function openRow(name: string): HTMLElement {
  const row = [...document.querySelectorAll("details")].find((one) => {
    const summary = one.querySelector("summary");
    return words(summary?.querySelector("[data-line-name]") ?? summary?.querySelector("span > span")) === name;
  });
  if (!row) throw new Error(`No row ${name}`);
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return row;
}
/** Presses a button by its name, whatever marks keep an amount inside it in its own direction. */
export const press = (place: HTMLElement, name: string | RegExp) =>
  fireEvent.click(within(place).getByRole("button", {
    name: (whole) => {
      const plain = whole.replace(/[\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
      return typeof name === "string" ? plain === name : name.test(plain);
    },
  }));
export const openWindow = (place: HTMLElement, name: string | RegExp) => {
  press(place, name);
  return screen.findByRole("dialog");
};
export const type = (window: HTMLElement, label: string | RegExp, value: string) =>
  fireEvent.change(within(window).getByLabelText(label), { target: { value } });
export const windowGone = () => waitFor(() => { if (screen.queryByRole("dialog")) throw new Error("The window is still open"); });
export const said = (window: HTMLElement) => waitFor(() => words(within(window).getByRole("alert")));
