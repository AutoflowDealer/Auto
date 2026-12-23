import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { StatusPanel } from "./StatusPanel";
import { TodoRow } from "./TodoRow";

afterEach(cleanup);

test("only the text's own words are coloured, never a [bracketed] name put into it", () => {
  render(
    <StatusPanel id="status" sentence="{car} is [waiting for {name}]." values={{ car: "Kia [GT] {name}", name: "Sami [2]" }}>
      <p>Below</p>
    </StatusPanel>,
  );
  const heading = screen.getByRole("heading", { name: "Kia [GT] {name} is waiting for Sami [2]." });
  const coloured = [...heading.querySelectorAll("span[class]")].map((part) => part.textContent);
  expect(coloured).toEqual(["waiting for Sami [2]"]);
});

test("a panel says whose turn it is before its sentence", () => {
  render(
    <StatusPanel id="status" turn="Needed from Lina" sentence="One task is late.">
      <p>Below</p>
    </StatusPanel>,
  );
  const [turn, sentence] = [screen.getByText("Needed from Lina"), screen.getByRole("heading")];
  expect(turn.compareDocumentPosition(sentence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test("a row's action is a link, a button that opens a dialog in place, or absent", () => {
  const onPress = vi.fn();
  render(
    <ul>
      <TodoRow title="Linked" action={{ href: "/deals/1", label: "Open the deal" }} />
      <TodoRow title="Dialog" action={{ onPress, label: "Confirm payment" }} />
      <TodoRow title="Read only" />
    </ul>,
  );
  expect(screen.getByRole("link", { name: "Open the deal" }).getAttribute("href")).toBe("/deals/1");
  const button = screen.getByRole("button", { name: "Confirm payment" });
  expect(button.getAttribute("aria-haspopup")).toBe("dialog");
  fireEvent.click(button);
  expect(onPress).toHaveBeenCalledTimes(1);
  const readOnly = screen.getByText("Read only").closest("li")!;
  expect(readOnly.querySelector("a, button")).toBeNull();
});
