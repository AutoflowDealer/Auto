/** The expenses page through its real address, and what it says. Test-only. */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ExpensesAddress from "@/app/(dashboard)/[orgId]/expenses/page";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { announce } from "./expensesServer";

export function openPage() {
  const whole = () => (
    <OrgProvider>
      <LanguageProvider>
        <main>
          <ExpensesAddress />
        </main>
      </LanguageProvider>
    </OrgProvider>
  );
  const view = render(whole());
  return {
    ...view,
    /** The server says something else now, and the page hears it. */
    changed: (change: () => void) =>
      act(() => {
        change();
        announce();
        view.rerender(whole());
      }),
  };
}

export const main = () => document.querySelector("main")!;
/** What an element says, without the marks that keep a number in its own direction, and with plain spaces. */
export const words = (element: Element | null) => (element?.textContent ?? "").replace(/[\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
export const waiting = () => document.getElementById("spend-waiting")?.closest("section") ?? null;

const summaries = () => [...document.querySelectorAll<HTMLElement>('li[id^="row-"] summary')];
/** The names in the list, from the top. */
export const names = () => summaries().map((summary) => words(summary.querySelector("bdi")));
export function rowOf(title: string): HTMLDetailsElement {
  const row = summaries().find((summary) => words(summary.querySelector("bdi")) === title)?.closest("details");
  if (!row) throw new Error(`No row ${title}`);
  return row;
}
/** jsdom does not say by itself that details were opened. */
export function unfold(details: HTMLDetailsElement): HTMLDetailsElement {
  details.open = true;
  fireEvent(details, new Event("toggle"));
  return details;
}
export const openRow = (title: string) => unfold(rowOf(title));
/** The answers of an opened row, by their question. */
export const facts = (row: HTMLElement) =>
  Object.fromEntries([...row.querySelectorAll("dl > div")].map((fact) => [words(fact.querySelector("dt")), words(fact.querySelector("dd"))]));

export const button = (name: string | RegExp, place: HTMLElement = main()) => within(place).queryByRole("button", { name });
export const press = (place: HTMLElement, name: string | RegExp) => fireEvent.click(within(place).getByRole("button", { name }));
export async function openWindow(place: HTMLElement, name: string | RegExp) {
  press(place, name);
  return screen.findByRole("dialog");
}
export const windowGone = () =>
  waitFor(() => {
    if (screen.queryByRole("dialog")) throw new Error("The window is still open");
  });
export const dialog = () => screen.getByRole("dialog");
/** A field of the open window by its question. An optional one says so after it. */
export const field = (question: string) =>
  within(dialog()).getByLabelText<HTMLInputElement>((_, element) => {
    const label = element instanceof HTMLElement && "labels" in element ? (element as HTMLInputElement).labels?.[0] : null;
    const said = words(label ?? null);
    return said === question || said === `${question} (optional)`;
  });
export const fill = (question: string, value: string) => fireEvent.change(field(question), { target: { value } });
export const pick = (answer: string) => fireEvent.click(within(dialog()).getByRole("radio", { name: answer }));
/** Far more than the longest list here needs. */
const STEPS = 60;
/**
 * What `find` finds once enough pages of the list have arrived. It counts steps, not time: each page arrives with a
 * timer of its own, and a slow machine needs the same number of them.
 */
export async function afterPages<T>(find: () => T): Promise<T> {
  for (let step = 0; step < STEPS; step += 1) {
    try {
      return find();
    } catch {
      await act(() => new Promise<void>((done) => setTimeout(done, 0)));
    }
  }
  return find();
}
/** Waits until the list was read as far as it is read by itself. */
export const settled = () => afterPages(() => screen.getByRole("heading", { name: "All expenses" }));
