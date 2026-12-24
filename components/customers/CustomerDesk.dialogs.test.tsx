import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ALL, asked, customer, id, ORG, resetServer, server, written } from "@/test-utils/customersServer";
import { choose, openCustomers, press, settle, type } from "@/test-utils/openCustomers";

vi.mock("convex/react", async () => (await import("@/test-utils/customersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("@/test-utils/customersServer")).nextNavigation);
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

  test("extra fields that failed do not add the customer twice", async () => {
    server.writes[CREATE] = async () => id("Dana");
    server.writes["orgCustomFields:setValues"] = refuses("synthetic failure");
    server.answers["orgCustomFields:list"] = () => [{ _id: "f1", fieldName: "Nickname", fieldType: "text", isActive: true }];
    openCustomers();
    fill();
    fireEvent.change(screen.getByPlaceholderText("Nickname"), { target: { value: "Dee" } });
    await add();
    expect(said.good).toEqual([]);
    expect(said.bad).toEqual([expect.stringContaining("The customer was added, but the extra fields were not saved.")]);
    expect(dialog()).toBeNull();
  });

  test("someone with the same phone is named while typing and can be opened", async () => {
    vi.useFakeTimers();
    server.answers["customers:checkDuplicates"] = () => ({ exactPhoneMatch: customer("Aida"), exactEmailMatch: null });
    openCustomers();
    fill();
    expect(asked("customers:checkDuplicates")).toEqual([]);
    act(() => { vi.advanceTimersByTime(600); });
    expect(dialog()?.textContent).toContain("We already have a customer with this phone or email: Aida Synthetic");
    fireEvent.click(screen.getByRole("button", { name: /^Open .*Aida/ }));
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
    server.answers["orgCustomFields:list"] = () => [{ _id: "f1", fieldName: "Nickname", fieldType: "text", isActive: true }];
    server.answers["orgCustomFields:getValues"] = () => [];
    server.writes["orgCustomFields:setValues"] = refuses("synthetic failure");
    openCustomers();
    await choose("Aida", "Edit");
    type("Phone (optional)", "");
    fireEvent.change(screen.getByPlaceholderText("Nickname"), { target: { value: "Dee" } });
    await save();
    expect(said.bad).toEqual(["The extra fields were not saved. Try again."]);
    delete server.writes["orgCustomFields:setValues"];
    await save();
    expect(written(UPDATE)).toEqual([{ orgId: ORG, customerId: "Aida", phone: "" }]);
    expect(written("orgCustomFields:setValues")).toHaveLength(2);
    expect(dialog()).toBeNull();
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

test("the name opens the customer, and one who cannot be opened says so", () => {
  server.answers["customers:get"] = () => new Error("synthetic failure");
  openCustomers();
  press("Aida Synthetic");
  expect(dialog()?.textContent).toContain("Their details could not be opened.");
});
