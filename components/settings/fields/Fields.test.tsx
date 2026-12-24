/**
 * SCRUM-1207: the extra fields page. Real page, dialogs and English words; only the server is replaced.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import FieldsPage from "@/app/(dashboard)/[orgId]/settings/custom-fields/page";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { newFieldKey } from "./fieldRecord";

type Row = { entityType: string };
const server = vi.hoisted(() => ({
  rows: [] as unknown[],
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (_: never, args: { entityType?: string }) =>
      (server.rows as Row[]).filter((row) => !args.entityType || row.entityType === args.entityType),
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/custom-fields" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
  }),
}));

const field = (_id: string, entityType: string, fieldName: string, more: object = {}) => ({
  _id, entityType, fieldName, fieldKey: _id, fieldType: "text", isRequired: false, isActive: true, order: 0, ...more,
});

beforeEach(() => {
  server.sent = [];
  server.answer = async () => null;
  server.rows = [
    field("l1", "lead", "Found us by", { fieldType: "select", options: ["Radio", "Friend"] }),
    field("c1", "vehicle", "Key number"),
    field("c2", "vehicle", "Old code", { isActive: false }),
  ];
});
afterEach(cleanup);

const names = () => screen.getAllByRole("listitem").map((item) => item.querySelector("summary bdi")?.textContent);
const open = (name: string) => {
  const found = screen.getAllByRole("listitem").find((item) => item.querySelector("summary bdi")?.textContent === name);
  if (!found) throw new Error(`no row called ${name}`);
  fireEvent.click(found.querySelector("summary")!);
  return within(found);
};
const dialog = () => within(screen.getByRole("dialog"));
const press = (where: { getByRole: typeof screen.getByRole }, name: string | RegExp) =>
  fireEvent.click(where.getByRole("button", { name }));
/** A refused save takes the button away for a moment. */
const pressAgain = async (name: string) => fireEvent.click(await dialog().findByRole("button", { name }));
const choose = (answer: string) => fireEvent.click(dialog().getByLabelText(answer));
const type = (label: string, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });

test("one list holds the fields of cars, customers and leads, and the filter narrows it", () => {
  render(<FieldsPage />);
  expect(names()).toEqual(["Key number", "Old code", "Found us by"]);
  press(screen, /^Leads/);
  expect(names()).toEqual(["Found us by"]);
  press(screen, /^Customers/);
  expect(screen.queryAllByRole("listitem")).toEqual([]);
});

test("an Arabic name gets a key of its own", async () => {
  server.rows = [field("x", "vehicle", "لون المقاعد", { fieldKey: "field" }), field("y", "customer", "الشغل", { fieldKey: "field_2" })];
  render(<FieldsPage />);
  press(screen, "Add a field");
  choose("Car");
  type("What is it called?", "رقم المفتاح");
  choose("Text");
  press(dialog(), "Add it");
  await waitFor(() =>
    expect(server.sent).toEqual([
      ["orgCustomFields:create", {
        orgId: "org-a", entityType: "vehicle", fieldName: "رقم المفتاح", fieldKey: "field_2", fieldType: "text",
        isRequired: false, options: undefined,
      }],
    ]),
  );
});

test("keys are never empty and never shared", () => {
  expect(newFieldKey("Key number!", [])).toBe("key_number");
  expect(newFieldKey("Key number", ["key_number", "key_number_2"])).toBe("key_number_3");
  expect(newFieldKey("رقم المفتاح", [])).toBe("field");
  expect(newFieldKey("رقم 2", [])).toBe("2");
  // Rows made by the old page hold an empty key: it is not reused.
  expect(newFieldKey("المكان", ["", "field"])).toBe("field_2");
});

test("nothing is added until it is known where it shows, what goes in it, and its choices", async () => {
  render(<FieldsPage />);
  press(screen, "Add a field");
  type("What is it called?", "Colour of seats");
  press(dialog(), "Add it");
  expect(dialog().getAllByRole("alert").map((alert) => alert.textContent)).toEqual([
    dictionaries.en.SetFieldWhereNeed, dictionaries.en.SetFieldWhatNeed,
  ]);
  choose("Car");
  choose("A choice from a list");
  await pressAgain("Add it");
  await waitFor(() => expect(dialog().getByRole("alert").textContent).toBe(dictionaries.en.SetFieldChoicesNeed));
  expect(server.sent).toEqual([]);

  type("The choices, one on each line", " Black \n\nGrey\nBlack");
  await pressAgain("Add it");
  await waitFor(() => expect(server.sent[0]?.[1]).toMatchObject({ fieldType: "select", options: ["Black", "Grey"] }));
});

test("a field added outside the open filter is not lost from view", async () => {
  render(<FieldsPage />);
  press(screen, /^Customers/);
  press(screen, "Add a field");
  choose("Lead");
  type("What is it called?", "Budget");
  choose("A number");
  press(dialog(), "Add it");
  await waitFor(() => expect(screen.getByRole("button", { name: /^All/ }).getAttribute("aria-pressed")).toBe("true"));
});

test("editing sends only what changed, and warns about answers a removed choice leaves behind", async () => {
  render(<FieldsPage />);
  press(open("Found us by"), "Edit");
  expect(dialog().queryByText(/No longer a choice/)).toBeNull();
  type("The choices, one on each line", "Friend\nWebsite");
  expect(dialog().getByText(/Radio.*keeps the old answer/)).toBeTruthy();
  press(dialog(), "Save");
  await waitFor(() =>
    expect(server.sent).toEqual([["orgCustomFields:update", { orgId: "org-a", fieldId: "l1", options: ["Friend", "Website"] }]]),
  );
});

test("what a colleague changed while the dialog was open is not put back", async () => {
  const page = render(<FieldsPage />);
  press(open("Found us by"), "Edit");
  server.rows = [field("l1", "lead", "Source", { fieldType: "select", options: ["Radio", "Friend", "Website"], isRequired: true })];
  page.rerender(<FieldsPage />);
  press(dialog(), "Save");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([]);
});

test("a name typed back to what it was does not undo a colleague's new name", async () => {
  const page = render(<FieldsPage />);
  press(open("Key number"), "Edit");
  type("New name", "Key");
  type("New name", "Key number");
  choose("Yes, put a star");
  server.rows = [field("c1", "vehicle", "Key code")];
  page.rerender(<FieldsPage />);
  press(dialog(), "Save");
  await waitFor(() =>
    expect(server.sent).toEqual([["orgCustomFields:update", { orgId: "org-a", fieldId: "c1", isRequired: true }]]),
  );
});

test("choices typed back with an empty line do not remove a colleague's new choice", async () => {
  const page = render(<FieldsPage />);
  press(open("Found us by"), "Edit");
  type("New name", "Found us by ");
  type("The choices, one on each line", "Radio\nFriend\n");
  server.rows = [field("l1", "lead", "Source", { fieldType: "select", options: ["Radio", "Friend", "Website"] })];
  page.rerender(<FieldsPage />);
  expect(dialog().queryByText(/No longer a choice/)).toBeNull();
  press(dialog(), "Save");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([]);
});

test("a field a colleague deleted meanwhile keeps its dialog, and the refusal is said there", async () => {
  server.answer = async () => {
    throw new ConvexError("Custom field not found in this organization.");
  };
  const page = render(<FieldsPage />);
  press(open("Key number"), "Edit");
  type("New name", "Key code");
  server.rows = [];
  page.rerender(<FieldsPage />);
  press(dialog(), "Save");
  expect((await dialog().findByRole("alert")).textContent).toContain("Custom field not found in this organization.");
});

test("deleting needs one more answer than the button, and hiding is not deleting", async () => {
  render(<FieldsPage />);
  press(open("Key number"), "Delete");
  press(dialog(), "Delete for good");
  expect(dialog().getByRole("alert").textContent).toBe(dictionaries.en.SetFieldDeleteNeed);
  expect(server.sent).toEqual([]);
  choose("Yes, delete what is in it");
  await pressAgain("Delete for good");
  await waitFor(() => expect(server.sent).toEqual([["orgCustomFields:remove", { orgId: "org-a", fieldId: "c1" }]]));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

  press(open("Key number"), "Hide");
  press(dialog(), "Hide");
  await waitFor(() =>
    expect(server.sent[1]).toEqual(["orgCustomFields:update", { orgId: "org-a", fieldId: "c1", isActive: false }]),
  );
});
