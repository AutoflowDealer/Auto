/** SCRUM-1207: what every settings list relies on when it asks for a name, a place or a yes. */
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { MoveDialog, NameDialog, SettingsDialog } from "./SettingsDialog";
import { movedAfter } from "./settingsChange";

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (key === "SetListNotSaved" ? "Not saved: {reason}" : key),
  }),
}));

afterEach(cleanup);

const renameDialog = (onSave: (name: string) => Promise<string>, onClose = () => {}) =>
  render(
    <NameDialog title="Rename" name="Radio" label="Name" ok="Save" taken={["Facebook"]} onSave={onSave} onClose={onClose} />,
  );
const type = (value: string) => fireEvent.change(screen.getByLabelText("Name"), { target: { value } });
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

test("a refusal is shown in the dialog, and what was typed stays", async () => {
  const closed = vi.fn();
  renameDialog(async () => {
    throw new ConvexError("The list is full.");
  }, closed);
  await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Name")));
  type("Radio ad");
  press("Save");

  const reason = await screen.findByRole("alert");
  expect(reason.textContent).toBe("Not saved: The list is full.");
  expect(document.activeElement).toBe(reason);
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Radio ad");
  expect(closed).not.toHaveBeenCalled();
});

test("a second press while saving does nothing, and saving closes the dialog", async () => {
  let finish = (_said: string) => {};
  const save = vi.fn(() => new Promise<string>((done) => { finish = done; }));
  const closed = vi.fn();
  renameDialog(save, closed);
  type("Radio ad");
  press("Save");
  press("WorkSaving");
  fireEvent.submit(screen.getByLabelText("Name").closest("form")!);
  expect(save).toHaveBeenCalledTimes(1);

  finish("Saved");
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
});

test("an empty name and a name already on the list are not sent", async () => {
  const save = vi.fn(async () => "Saved");
  renameDialog(save);
  type("  ");
  press("Save");
  expect((await screen.findByRole("alert")).textContent).toBe("SetListNeedName");
  type(" facebook ");
  await waitFor(() => press("Save"));
  await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("SetListTakenName"));
  expect(save).not.toHaveBeenCalled();
});

test("a name left as it was closes without writing, so a translated ready name is not frozen", async () => {
  const save = vi.fn(async () => "Saved");
  const closed = vi.fn();
  renameDialog(save, closed);
  press("Save");
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  expect(save).not.toHaveBeenCalled();
});

test("a name left as it was does not undo what a colleague wrote meanwhile", async () => {
  const save = vi.fn(async () => "Saved");
  const closed = vi.fn();
  const dialog = (name: string) => (
    <NameDialog title="Rename" name={name} label="Name" ok="Save" taken={[]} onSave={save} onClose={closed} />
  );
  const { rerender } = render(dialog("Radio"));
  rerender(dialog("Morning radio"));
  press("Save");
  await waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
  expect(save).not.toHaveBeenCalled();
});

test("moving sends the whole new order, and nothing until a place is chosen", async () => {
  const move = vi.fn(async () => null);
  const rows = ["a", "b", "c"].map((id) => ({ id, name: id.toUpperCase() }));
  render(<MoveDialog rows={rows} id="c" onMove={move} onClose={() => {}} />);
  press("SetListMoveOk");
  expect((await screen.findByRole("alert")).textContent).toBe("SetListMoveNeed");
  expect(move).not.toHaveBeenCalled();

  fireEvent.change(screen.getByLabelText("SetListMoveWhere"), { target: { value: "first" } });
  press("SetListMoveOk");
  await waitFor(() => expect(move).toHaveBeenCalledWith(["c", "a", "b"]));
});

test("a yes-or-no dialog runs only on its own button", () => {
  const save = vi.fn(async () => null);
  const closed = vi.fn();
  render(<SettingsDialog title="Sure?" name="Radio" ok="Delete" onSave={save} onClose={closed} />);
  press("WorkBack");
  expect(closed).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
});

test("a row can be put after a later one, after an earlier one, or first", () => {
  expect(movedAfter(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
  expect(movedAfter(["a", "b", "c", "d"], "d", "a")).toEqual(["a", "d", "b", "c"]);
  expect(movedAfter(["a", "b", "c", "d"], "c", null)).toEqual(["c", "a", "b", "d"]);
});
