/**
 * What becomes of a stored answer whose choice was taken off the list. The extra fields page tells the
 * owner this before the choice goes (SetFieldGone_*), so a change here has to change those words too.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { CustomFieldsSection, useSaveCustomFieldValues } from "./CustomFieldsSection";

const server = vi.hoisted(() => ({
  sent: [] as Record<string, unknown>[],
  fields: [{ _id: "f1", fieldName: "Found us by", fieldType: "select", options: ["Friend"], isRequired: true, isActive: true }],
  values: [{ fieldId: "f1", value: "Radio" }],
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

/** The section in a form, saved as the car, customer and lead dialogs save it. */
function Form({ onlyEdits }: Readonly<{ onlyEdits: boolean }>) {
  const [values, setValues] = useState<Record<string, string>>({});
  const save = useSaveCustomFieldValues({ onlyEdits });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void save("org-a", "lead", "one", values);
      }}
    >
      <CustomFieldsSection orgId="org-a" entityType="lead" entityId="one" onChange={setValues} onlyEdits={onlyEdits} />
      <output>{JSON.stringify(values)}</output>
      <button>Save</button>
    </form>
  );
}

beforeEach(() => {
  server.sent = [];
});
afterEach(cleanup);

test("a car or a customer shows the field empty and keeps the stored answer when saved", async () => {
  render(<Form onlyEdits={false} />);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe('{"f1":""}'));
  expect(screen.getByRole("combobox").textContent).toBe("Select Found us by");
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(server.sent).toEqual([]);
});

test("a lead shows the field empty and the stored answer is cleared when it is saved", async () => {
  render(<Form onlyEdits />);
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe('{"f1":""}'));
  fireEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(server.sent).toEqual([{ orgId: "org-a", entityType: "lead", entityId: "one", values: [{ fieldId: "f1", value: "" }] }]);
});
