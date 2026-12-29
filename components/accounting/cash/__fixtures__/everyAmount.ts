/** Every amount that a page and each of its windows show, in either language. Test-only. */
import { cleanup, fireEvent, screen } from "@testing-library/react";
import { expect } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { page, words } from "./openCash";

/** 316.854 of a currency with three decimals: it reads 316.85 or 317 when its decimals are taken for two or none. */
export const EXACT = 316_854;
export const SHOWN = "316.854";
export const TWICE = "633.708";
export type Locale = "en" | "ar";

/** A currency, a figure up to its last digit, or any other sign. Spaces and the ends of texts count for nothing. */
const PIECE = /JOD|د\.أ|\d+(?:,\d+)*(?:\.\d+)?|[^\s|]/g;
const isFigure = (piece = "") => /^\d/.test(piece);
/** The figures that carry a currency, before or after it. Texts that only stand beside each other are kept apart. */
export function amountsIn(root: Element): string[] {
  const texts: string[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) texts.push(walker.currentNode.textContent!.replace(/[\u200e\u200f\u2066-\u2069]/g, ""));
  const pieces = texts.join("|").match(PIECE) ?? [];
  const amounts: string[] = [];
  for (let place = 0; place + 1 < pieces.length; place++) {
    const [first, second] = [pieces[place]!, pieces[place + 1]!];
    const before = isFigure(first) && ["JOD", "د.أ"].includes(second);
    if (!before && !(first === "JOD" && isFigure(second))) continue;
    amounts.push(before ? first : second);
    // A currency belongs to one figure only.
    place++;
  }
  return amounts;
}

function openRows() {
  for (const row of document.querySelectorAll("details")) {
    row.open = true;
    fireEvent(row, new Event("toggle"));
  }
}
const openers = () => [...document.querySelectorAll<HTMLButtonElement>('main button[aria-haspopup="dialog"]')];

/** Types the amount, and makes the first choice of each list, a different one where a window has two. */
function fill(dialog: HTMLElement) {
  const radio = dialog.querySelector('input[type="radio"]');
  if (radio) fireEvent.click(radio);
  dialog.querySelectorAll("select").forEach((list, place) =>
    fireEvent.change(list, { target: { value: list.options[Math.min(place + 1, list.options.length - 1)]!.value } }));
  for (const field of dialog.querySelectorAll('input[inputmode="decimal"]')) fireEvent.change(field, { target: { value: SHOWN } });
}

/** Draws the page, opens every row, then opens every window that a button of the page offers, one after the other. */
export async function everyAmount(draw: () => Promise<unknown>) {
  await draw();
  openRows();
  const onPage = amountsIn(page());
  const windows: { button: string; amounts: string[] }[] = [];
  const all = openers().length;
  for (let place = 0; place < all; place++) {
    const button = openers()[place]!;
    fireEvent.click(button);
    const dialog = await screen.findByRole("dialog");
    fill(dialog);
    windows.push({ button: words(button), amounts: amountsIn(dialog) });
    cleanup();
    await draw();
    openRows();
  }
  return { onPage, windows };
}

/** The windows behind the buttons with these words show the exact amount, and nothing anywhere shows another one. */
export function expectExact(seen: Awaited<ReturnType<typeof everyAmount>>, locale: Locale, buttons: readonly string[]) {
  const other = [...seen.onPage, ...seen.windows.flatMap(({ amounts }) => amounts)].filter((amount) => amount !== SHOWN && amount !== TWICE);
  expect(other).toEqual([]);
  expect(seen.onPage).toContain(SHOWN);
  const { [locale]: texts } = dictionaries as Record<Locale, Record<string, string>>;
  for (const key of buttons) {
    const start = texts[key]!.split("{")[0]!;
    const behind = seen.windows.filter(({ button }) => button.startsWith(start));
    expect(behind, `${key} opens a window`).not.toEqual([]);
    for (const { amounts } of behind) expect(amounts, key).toContain(SHOWN);
  }
}
