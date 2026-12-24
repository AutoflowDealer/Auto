import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ALL, asked, customer, id, ORG, resetServer, server, written } from "./__fixtures__/customersServer";
import { choose, openCustomers, press, settle, type } from "./__fixtures__/openCustomers";

vi.mock("convex/react", async () => (await import("./__fixtures__/customersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/customersServer")).nextNavigation);
const said = vi.hoisted(() => ({ good: [] as unknown[], bad: [] as unknown[] }));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (words: unknown) => said.good.push(words), error: (words: unknown) => said.bad.push(words) },
}));

const CREATE = "customers:create";
const UPDATE = "customers:update";
const REMOVE = "customers:softDelete";
const refuses = (words: string) => () => Promise.reject(new Error(words));
const dialog = () => screen.queryByRole("dialog");
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label);
const save = async () => { press("Save"); await settle(); };
const FIELDS = "orgCustomFields:list";
const SET_FIELDS = "orgCustomFields:setValues";
const nickname = (isActive: boolean) => () => [{ _id: "f1", fieldName: "Nickname", fieldType: "text", isActive }];
const writeNickname = () => fireEvent.change(screen.getByPlaceholderText("Nickname"), { target: { value: "Dee" } });

beforeEach(() => {
  resetServer();
  said.good = [];
  said.bad = [];
  server.list = { results: [customer("Aida", { email: "aida@example.test" })], status: "Exhausted" };
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("adding", () => {
  function fill() {
    press("Add Customer");
    type("First Name", " Dana ");
    type("Last Name", "Synthetic");
    type("Phone (optional)", "0790000009");
  }
  const add = async () => {
    fireEvent.submit(dialog()!.querySelector("form")!);
    await settle();
  };

  test("sends what was written, trimmed, and closes", async () => {
    server.writes[CREATE] = async () => id("Dana");
    openCustomers();
    fill();
    await add();
    expect(written(CREATE)).toEqual([{ orgId: ORG, firstName: "Dana", lastName: "Synthetic", phone: "0790000009" }]);
    expect(said.good).toEqual(["Customer added successfully"]);
    expect(dialog()).toBeNull();
  });

  test("needs both names and a whole email, and sends nothing until they are right", async () => {
    openCustomers();
    press("Add Customer");
    type("Email (optional)", "dana@");
    await add();
    expect(screen.getAllByRole("alert").map((one) => one.textContent)).toEqual([
      "Write the first name.", "Write the last name.", "This email is not complete.",
    ]);
    expect(field("First Name").getAttribute("aria-invalid")).toBe("true");
    expect(written(CREATE)).toEqual([]);
  });

  test("a refusal is said in plain words and keeps what was written, also when the list starts again", async () => {
    server.writes[CREATE] = refuses("A customer with phone 0790000009 already exists: Aida");
    const page = openCustomers();
    fill();
    await add();
    expect(said.bad).toEqual(["Another customer already has this phone number."]);
    page.changed(() => { server.list.results = new Error("synthetic failure"); });
    expect(field("First Name").value).toBe(" Dana ");
  });

  test("extra fields that failed stay written, and the next presses save only them to the same customer", async () => {
    server.writes[CREATE] = async () => id("Dana");
    server.writes[SET_FIELDS] = refuses("synthetic failure");
    server.answers[FIELDS] = nickname(true);
    openCustomers();
    fill();
    writeNickname();
    await add();
    expect(said.good).toEqual([]);
    expect(screen.getByRole("alert").textContent).toContain("The customer was added, but the extra fields were not saved.");
    expect(screen.queryByLabelText("First Name")).toBeNull();
    expect(screen.getByPlaceholderText<HTMLInputElement>("Nickname").value).toBe("Dee");
    await save();
    expect(said.bad).toEqual(["The extra fields were not saved. Try again."]);
    delete server.writes[SET_FIELDS];
    await save();
    expect(written(CREATE)).toHaveLength(1);
    const sent = { orgId: ORG, entityType: "customer", entityId: "Dana", values: [{ fieldId: "f1", value: "Dee" }] };
    expect(written(SET_FIELDS)).toEqual([sent, sent, sent]);
    expect(said.good).toEqual(["Customer added successfully"]);
    expect(dialog()).toBeNull();
  });

  test.each([["turned off", nickname(false)], ["removed", () => []]])("a field that was %s after it was written is not sent", async (_, fields) => {
    server.writes[CREATE] = async () => id("Dana");
    server.answers[FIELDS] = nickname(true);
    const page = openCustomers();
    fill();
    writeNickname();
    page.changed(() => { server.answers[FIELDS] = fields; });
    expect(screen.queryByPlaceholderText("Nickname")).toBeNull();
    await add();
    expect(written(CREATE)).toHaveLength(1);
    expect(written(SET_FIELDS)).toEqual([]);
  });

  test("a customer added while the extra fields cannot be shown is said to be without them, until they are back", async () => {
    server.writes[CREATE] = async () => id("Dana");
    server.answers[FIELDS] = nickname(true);
    const page = openCustomers();
    fill();
    writeNickname();
    page.changed(() => { server.answers[FIELDS] = () => new Error("synthetic failure"); });
    await add();
    expect(said.good).toEqual([]);
    expect(dialog()?.textContent).toContain("The customer was added, but the extra fields were not saved.");
    page.changed(() => { server.answers[FIELDS] = nickname(true); });
    press("Show them again");
    await save();
    expect(written(CREATE)).toHaveLength(1);
    expect(written(SET_FIELDS)).toEqual([{ orgId: ORG, entityType: "customer", entityId: "Dana", values: [{ fieldId: "f1", value: "Dee" }] }]);
    expect(dialog()).toBeNull();
  });

  test("a save that finishes late closes only its own window, not the one opened since", async () => {
    let finish = (_: unknown) => {};
    server.writes[CREATE] = () => new Promise((resolve) => { finish = resolve; });
    const page = openCustomers();
    fill();
    await add();
    // The permission goes while it saves, which takes the window away.
    page.changed(() => { server.permissions = ALL.filter((one) => one !== "create:customers"); });
    await choose("Aida", "Edit");
    type("Address (optional)", "Synthetic street");
    finish(id("Dana"));
    await settle();
    expect(said.good).toEqual(["Customer added successfully"]);
    expect(field("Address (optional)").value).toBe("Synthetic street");
  });

  test("someone with the same phone is named while typing, and opens only after the loss is accepted", async () => {
    vi.useFakeTimers();
    server.answers["customers:checkDuplicates"] = () => ({ exactPhoneMatch: customer("Aida"), exactEmailMatch: null });
    openCustomers();
    fill();
    expect(asked("customers:checkDuplicates")).toEqual([]);
    act(() => { vi.advanceTimersByTime(600); });
    expect(dialog()?.textContent).toContain("We already have a customer with this phone or email: Aida Synthetic");
    const open = () => fireEvent.click(screen.getByRole("button", { name: /^Open .*Aida/ }));
    open();
    expect(dialog()?.textContent).toContain("What you wrote here is not saved and will be lost.");
    press("Keep writing");
    expect(field("First Name").value).toBe(" Dana ");
    expect(asked("customers:get")).toEqual([]);
    open();
    fireEvent.click(screen.getByRole("button", { name: /^Leave it and open .*Aida/ }));
    expect(asked("customers:get")).toEqual([{ orgId: ORG, customerId: "Aida" }]);
  });

  test("closes when the permission is withdrawn", () => {
    const page = openCustomers();
    press("Add Customer");
    page.changed(() => { server.permissions = ALL.filter((one) => one !== "create:customers"); });
    expect(dialog()).toBeNull();
  });

  test("from an Excel file opens the import", () => {
    openCustomers();
    press("From an Excel file");
    expect(dialog()?.textContent).toMatch(/import/i);
  });
});

describe("changing", () => {
  test("sends only what was changed, over what a colleague saved meanwhile", async () => {
    const page = openCustomers();
    await choose("Aida", "Edit");
    type("Address (optional)", "Synthetic street");
    page.changed(() => { server.list.results = [customer("Aida", { phone: "0790000077", email: "aida@example.test" })]; });
    await save();
    expect(written(UPDATE)).toEqual([{ orgId: ORG, customerId: "Aida", address: "Synthetic street" }]);
    expect(said.good).toEqual(["Customer updated successfully"]);
    expect(dialog()).toBeNull();
  });

  test("a second try after the extra fields failed sends only them", async () => {
    server.answers[FIELDS] = nickname(true);
    server.answers["orgCustomFields:getValues"] = () => [];
    server.writes[SET_FIELDS] = refuses("synthetic failure");
    openCustomers();
    await choose("Aida", "Edit");
    type("Phone (optional)", "");
    writeNickname();
    await save();
    expect(said.bad).toEqual(["The extra fields were not saved. Try again."]);
    delete server.writes[SET_FIELDS];
    await save();
    expect(written(UPDATE)).toEqual([{ orgId: ORG, customerId: "Aida", phone: "" }]);
    expect(written(SET_FIELDS)).toHaveLength(2);
    expect(dialog()).toBeNull();
  });

  test("extra fields outlive a failed read, and no save passes them by meanwhile", async () => {
    server.answers[FIELDS] = nickname(true);
    const page = openCustomers();
    await choose("Aida", "Edit");
    writeNickname();
    page.changed(() => { server.answers[FIELDS] = () => new Error("synthetic failure"); });
    expect(screen.queryByPlaceholderText("Nickname")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("The extra fields cannot be shown now.");
    await save();
    expect(said).toMatchObject({ good: [], bad: ["The extra fields were not saved. Try again."] });
    page.changed(() => { server.answers[FIELDS] = nickname(true); });
    press("Show them again");
    expect(screen.getByPlaceholderText<HTMLInputElement>("Nickname").value).toBe("Dee");
    await save();
    expect(written(SET_FIELDS)).toEqual([{ orgId: ORG, entityType: "customer", entityId: "Aida", values: [{ fieldId: "f1", value: "Dee" }] }]);
    expect(said.good).toEqual(["Customer updated successfully"]);
    expect(dialog()).toBeNull();
  });

  test("extra fields that cannot be read stop nothing when nothing was written in them", async () => {
    server.answers[FIELDS] = () => new Error("synthetic failure");
    openCustomers();
    await choose("Aida", "Edit");
    expect(screen.queryByRole("alert")).toBeNull();
    type("Phone (optional)", "0790000008");
    await save();
    expect(written(UPDATE)).toHaveLength(1);
    expect(dialog()).toBeNull();
  });

  test("an old email that is not a whole one stops nothing until it is changed", async () => {
    server.list.results = [customer("Aida", { email: "aida@" })];
    openCustomers();
    await choose("Aida", "Edit");
    type("Email (optional)", "aida@example");
    await save();
    expect(screen.getByRole("alert").textContent).toBe("This email is not complete.");
    type("Email (optional)", "aida@");
    type("Phone (optional)", "0790000008");
    await save();
    expect(written(UPDATE)).toEqual([{ orgId: ORG, customerId: "Aida", phone: "0790000008" }]);
    expect(dialog()).toBeNull();
  });

  test("the window promises no emptied email", async () => {
    openCustomers();
    await choose("Aida", "Edit");
    expect(dialog()?.textContent).toContain("A field you empty is really emptied, except the email.");
  });

  test("a surname may be missing, and an email on file cannot be emptied", async () => {
    server.list.results = [customer("Aida", { lastName: "", email: "aida@example.test" })];
    openCustomers();
    await choose("Aida", "Edit");
    type("Email (optional)", "");
    await save();
    expect(screen.getAllByRole("alert").map((one) => one.textContent)).toEqual(["An email cannot be emptied yet. Write the right one."]);
    expect(written(UPDATE)).toEqual([]);
  });

  test("closes when the permission is withdrawn", async () => {
    const page = openCustomers();
    await choose("Aida", "Edit");
    expect(dialog()).toBeTruthy();
    page.changed(() => { server.permissions = ALL.filter((one) => one !== "edit:customers"); });
    expect(dialog()).toBeNull();
  });
});

describe("removing", () => {
  test("asks first, naming the customer, and removes once", async () => {
    openCustomers();
    await choose("Aida", "Remove");
    expect(dialog()?.textContent).toMatch(/Remove the customer\?.*Aida Synthetic/);
    expect(written(REMOVE)).toEqual([]);
    press("Remove");
    await settle();
    expect(written(REMOVE)).toEqual([{ orgId: ORG, customerId: "Aida" }]);
    expect(dialog()).toBeNull();
  });

  test("shows why the server refused, and stays open", async () => {
    server.writes[REMOVE] = refuses("Cannot delete customer with associated sales records.");
    openCustomers();
    await choose("Aida", "Remove");
    press("Remove");
    await settle();
    expect(screen.getByRole("alert").textContent).toBe("The customer was not removedThey have a sale on file.");
    expect(said.good).toEqual([]);
  });

  test("closes when the permission is withdrawn", async () => {
    const page = openCustomers();
    await choose("Aida", "Remove");
    page.changed(() => { server.permissions = ALL.filter((one) => one !== "delete:customers"); });
    expect(dialog()).toBeNull();
  });
});

test("someone who may not edit still finds the national ID in the details", () => {
  server.permissions = ALL.filter((one) => one !== "edit:customers");
  server.answers["customers:get"] = () => customer("Aida", { nationalId: "0000000001" });
  server.answers["customers:getRelations"] = () => ({ sales: [], leads: [], tasks: [], quotes: [], deposits: [], depositsTruncated: false });
  openCustomers();
  press("Aida Synthetic");
  expect(dialog()?.textContent).toContain("0000000001");
});

test("the name opens the customer, and one who cannot be opened says so", () => {
  server.answers["customers:get"] = () => new Error("synthetic failure");
  openCustomers();
  press("Aida Synthetic");
  expect(dialog()?.textContent).toContain("Their details could not be opened.");
});
