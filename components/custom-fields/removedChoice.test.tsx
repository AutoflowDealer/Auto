/**
 * What becomes of a stored answer whose choice was taken off the list. The extra fields page tells the
 * owner this before the choice goes (SetFieldGone_*), so a change here has to change those words too.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { CustomFieldsSection, NO_OWN_FIELDS, useSaveCustomFieldValues } from "./CustomFieldsSection";

const server = vi.hoisted(() => ({
  sent: [] as Record<string, unknown>[],
  fields: [{ _id: "f1", fieldName: "Found us by", fieldType: "select", options: ["Friend"], isRequired: true, isActive: true }],
  values: [] as { fieldId: string; value: string }[] | undefined,
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: never) => (getFunctionName(ref) === "orgCustomFields:list" ? server.fields : server.values),
    useMutation: () => async (args: Record<string, unknown>) => {
      server.sent.push(args);
    },
  };
});

/** As the car dialog holds and saves it. */
function CarForm() {
  const [values, setValues] = useState<Record<string, string>>({});
  const save = useSaveCustomFieldValues();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save("org-a", "vehicle", "one", values);
      }}
    >
      <CustomFieldsSection orgId="org-a" entityType="vehicle" entityId="one" onChange={setValues} />
      <button>Save</button>
    </form>
  );
}

/** As the customer and lead dialogs hold and save it. */
function DraftForm() {
  const [draft, setDraft] = useState(NO_OWN_FIELDS);
  const save = useSaveCustomFieldValues({ onlyEdits: true });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save("org-a", "lead", "one", draft.edits);
      }}
    >
      <CustomFieldsSection orgId="org-a" entityType="lead" entityId="one" draft={draft} setDraft={setDraft} />
      <button>Save</button>
    </form>
  );
}

// jsdom implements none of the pointer-capture surface Radix reaches for.
beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.releasePointerCapture = () => {};
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  server.sent = [];
  server.values = [{ fieldId: "f1", value: "Radio" }];
});
afterEach(cleanup);

const pressSave = () => fireEvent.click(screen.getByRole("button", { name: "Save" }));

// A car form sends every answer it holds, so there the stored one goes back as it was. A draft sends nothing.
const answerAsStored = { orgId: "org-a", entityType: "vehicle", entityId: "one", values: [{ fieldId: "f1", value: "Radio" }] };

describe.each([
  ["a car", CarForm, [answerAsStored]],
  ["a customer or a lead", DraftForm, []],
])("%s whose stored answer is no longer a choice", (_, Form, sentOnSave) => {
  test("shows the field empty and keeps the answer when the answers came with the fields", () => {
    render(<Form />);
    expect(screen.getByRole("combobox").textContent).toBe("");
    pressSave();
    expect(server.sent).toEqual(sentOnSave);
  });

  test("shows the field empty and keeps the answer when the answers came after the fields", () => {
    server.values = undefined;
    const page = render(<Form />);
    server.values = [{ fieldId: "f1", value: "Radio" }];
    page.rerender(<Form />);
    expect(screen.getByRole("combobox").textContent).toBe("");
    pressSave();
    expect(server.sent).toEqual(sentOnSave);
  });
});

test("a choice a person makes is saved", () => {
  render(<DraftForm />);
  fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter", code: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: "Friend" }));
  pressSave();
  expect(server.sent).toEqual([
    { orgId: "org-a", entityType: "lead", entityId: "one", values: [{ fieldId: "f1", value: "Friend" }] },
  ]);
});
