import { fireEvent, render, screen } from "@testing-library/react";

/**
 * The deal page keeps its records in closed sections and its corrections in the Options menu. A test reaches them
 * the way a person does: by opening what holds them first.
 */
function press(button: Element | null) {
  if (button && button.getAttribute("aria-expanded") === "false") fireEvent.click(button);
}

/** Opens every closed section of the deal page, or only the named ones. */
export function openSections(...keys: string[]) {
  const wanted = keys.length > 0
    ? keys.map((key) => `deal-section-${key}-button`)
    : null;
  for (const button of Array.from(document.querySelectorAll('button[id^="deal-section-"]'))) {
    if (!wanted || wanted.includes(button.id)) press(button);
  }
}

/** `render`, then every section opened: for tests whose subject is inside one. */
export function renderOpened(...args: Parameters<typeof render>): ReturnType<typeof render> {
  const view = render(...args);
  openSections();
  return view;
}

/** What the Options menu offers under this test id, with the menu opened first. `queryOption` is for "not offered". */
export function option(testId: string): HTMLElement {
  openOptions();
  return screen.getByTestId(testId);
}

export function queryOption(testId: string): HTMLElement | null {
  openOptions();
  return screen.queryByTestId(testId);
}

/**
 * Opens the Options menu, when the page draws one: it is not drawn with nothing in it, so "not offered" reads the same
 * either way. While it is open the rest of the page is out of reach for role queries, as for a person.
 */
export function openOptions() {
  const trigger = screen.queryByTestId("deal-options");
  if (!trigger || trigger.getAttribute("aria-expanded") === "true") return;
  fireEvent.keyDown(trigger, { key: "Enter" });
}
