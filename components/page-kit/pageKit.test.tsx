import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ClosedRow } from "./ClosedRow";
import { PageHead } from "./PageFrame";
import { StatusPanel } from "./StatusPanel";
import { TodoRow } from "./TodoRow";

afterEach(cleanup);

test.each(["Approvals", "الموافقات"])("a page title without a label reads exactly %s", (title) => {
  render(<PageHead title={title} />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(title);
});

test("a page label stays separated from its title", () => {
  render(<PageHead name="Customers" title="Sami" />);
  expect(screen.getByRole("heading", { name: "Customers: Sami" }).textContent).toBe("Customers: Sami");
});

test("only the text's own words are coloured, never a [bracketed] name put into it", () => {
  render(
    <StatusPanel id="status" sentence="{car} is [waiting for {name}]." values={{ car: "Kia [GT] {name}", name: "Sami [2]" }}>
      <p>Below</p>
    </StatusPanel>,
  );
  const heading = screen.getByRole("heading", { name: "Kia [GT] {name} is waiting for Sami [2]." });
  const coloured = [...heading.querySelectorAll(".text-\\(--show-accent-text\\)")].map((part) => part.textContent);
  expect(coloured).toEqual(["waiting for Sami [2]"]);
});

test("a Latin name in an Arabic sentence stands apart from its direction", () => {
  render(
    <StatusPanel id="status" sentence="{car} [ناطرة {name}]." values={{ car: "Kia [GT]", name: "Sami (2)" }}>
      <p>تحت</p>
    </StatusPanel>,
  );
  const heading = screen.getByRole("heading", { name: "Kia [GT] ناطرة Sami (2)." });
  expect([...heading.querySelectorAll("bdi")].map((name) => name.textContent)).toEqual(["Kia [GT]", "Sami (2)"]);
});

test("a deal number is never cut at its hyphen, and a name still wraps", () => {
  render(
    <StatusPanel id="status" sentence="{deal} {name}" values={{ deal: "D-001042", name: "Al-Rashid" }}>
      <p>Below</p>
    </StatusPanel>,
  );
  expect(screen.getByText("D-001042").className).toBe("whitespace-nowrap");
  expect(screen.getByText("Al-Rashid").className).toBe("");
});

test("what is not one of the sentence's own places is left as it is written", () => {
  render(
    <StatusPanel id="status" sentence="{name! {__proto__} {toString} {name}" values={{ name: "Sami" }}>
      <p>Below</p>
    </StatusPanel>,
  );
  expect(screen.getByRole("heading").textContent).toBe("{name! {__proto__} {toString} Sami");
});

test("a panel says whose turn it is before its sentence, and says nothing when it is nobody's", () => {
  const panel = (turn?: string) => (
    <StatusPanel id="status" turn={turn} sentence="One task is late.">
      <p>Below</p>
    </StatusPanel>
  );
  const { rerender } = render(panel("Needed from Lina"));
  const section = screen.getByRole("region", { name: "One task is late." });
  expect(section.textContent).toBe("Needed from LinaOne task is late.Below");
  rerender(panel());
  expect(section.firstElementChild).toBe(screen.getByRole("heading"));
});

test.each([
  ["throws away what it held", false, ""],
  ["keeps what was typed in it, when it asks for that", true, "Half a reply"],
])("closing a row %s", (_, keep, left) => {
  render(
    <ClosedRow title="Chat" keepOnceOpened={keep}>
      <input aria-label="Reply" />
    </ClosedRow>,
  );
  const row = screen.getByText("Chat").closest("details")!;
  const turn = (open: boolean) => {
    row.open = open;
    fireEvent(row, new Event("toggle"));
  };
  // Nothing is made, and nothing inside is read, before someone opens it.
  expect(row.querySelector("input")).toBeNull();
  turn(true);
  fireEvent.change(screen.getByLabelText("Reply"), { target: { value: "Half a reply" } });
  turn(false);
  turn(true);
  expect(screen.getByLabelText<HTMLInputElement>("Reply").value).toBe(left);
});

test("a closed row inside an opened one does not show itself as open", () => {
  render(
    <ClosedRow title="Other cheques" startOpen>
      <ClosedRow title="Sami">Details</ClosedRow>
    </ClosedRow>,
  );
  const arrowIsTurned = (title: string) =>
    [...screen.getByText(title).closest("summary")!.querySelector("svg")!.classList].some((name) => name.endsWith("rotate-180"));
  expect([arrowIsTurned("Other cheques"), arrowIsTurned("Sami")]).toEqual([true, false]);
});

test("a row's action is a link,a button that opens a dialog in place, or absent", () => {
  function Rows() {
    const [open, setOpen] = useState(false);
    return (
      <ul>
        <TodoRow title="Linked" action={{ href: "/deals/1", label: "Open the deal" }} />
        <TodoRow title="Dialog" action={{ onPress: () => setOpen(true), label: "Confirm payment" }} />
        <TodoRow title="Read only" />
        {open && <li role="dialog">Opened</li>}
      </ul>
    );
  }
  render(<Rows />);
  expect(screen.getByRole("link", { name: "Open the deal" }).getAttribute("href")).toBe("/deals/1");
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Confirm payment" });
  expect(button.getAttribute("aria-haspopup")).toBe("dialog");
  // A native button in the tab order: the browser itself presses it on Enter and Space.
  expect([button.tagName, button.type, button.tabIndex, button.disabled]).toEqual(["BUTTON", "button", 0, false]);
  button.focus();
  expect(document.activeElement).toBe(button);
  fireEvent.click(button);
  expect(screen.getByRole("dialog").textContent).toBe("Opened");
  const readOnly = screen.getByText("Read only").closest("li")!;
  expect(readOnly.querySelector("a, button")).toBeNull();
});
