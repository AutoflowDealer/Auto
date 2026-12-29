/** The journal and the manual entries through their real addresses, and what they say. Test-only. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import AccountingPartPage from "@/app/(dashboard)/[orgId]/accounting/[part]/page";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { forget } from "./booksServer";

/** One accounting page through its real address, with its guard. */
export async function openPart(part: "journal" | "manual" | "assets") {
  const address = await AccountingPartPage({ params: Promise.resolve({ orgId: "org-a", part }) });
  const whole = () => (
    <OrgProvider>
      <LanguageProvider>
        <main>{address}</main>
      </LanguageProvider>
    </OrgProvider>
  );
  const view = render(whole());
  // Its code is loaded after the page around it.
  await waitFor(
    () => {
      const marked = document.querySelector("[data-accounting-page]");
      if (!document.querySelector("main h1") || (marked && /^Loading\W*$/.test(words(marked)))) throw new Error("The page is still loading");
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
export const words = (element: Element | null | undefined) =>
  (element?.textContent ?? "").replace(/[\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
export const page = () => document.querySelector("main")!;

/** Opens the closed row of an entry. The browser says that a row was opened; jsdom does not do it by itself. */
export function openEntry(id: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(`[data-entry-id="${id}"]`)!;
  const details = row.querySelector("details")!;
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return row;
}
export const press = (testId: string, place: HTMLElement = document.body) => fireEvent.click(within(place).getByTestId(testId));
export const pressNamed = (name: string, place: HTMLElement = document.body) =>
  fireEvent.click(within(place).getByRole("button", { name }));
export const type = (testId: string, value: string) => fireEvent.change(screen.getByTestId(testId), { target: { value } });
export const theWindow = () => screen.queryByRole("dialog");
export const windowGone = () =>
  waitFor(() => {
    if (theWindow()) throw new Error("The window is still open");
  });
