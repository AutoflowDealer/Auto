/**
 * SCRUM-1207: the branches page. Real page, dialogs and English words; only the server is replaced.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import BranchesPage from "@/app/(dashboard)/[orgId]/settings/branches/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never) => server.rows[getFunctionName(ref)];
  return {
    useQuery: read,
    useQueries: (queries: Record<string, { query: never }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query }]) => [key, read(query)])),
    usePaginatedQuery: (ref: never) => ({ results: (read(ref) as { page?: unknown[] } | undefined)?.page ?? [] }),
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/branches" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
  }),
}));

const airport = {
  _id: "b1", name: "Airport Road", address: "Amman", phone: "0790000001", additionalPhones: ["0790000002", "0790000003"],
  managerId: "u-old", managerName: "Sami", isActive: true,
};
const zarqa = { _id: "b2", name: "Zarqa", managerName: "Unassigned", isActive: false };
const person = (userId: string, userName: string, roleName: string) => ({ userId, userName, roleName, isSystemOwnerRole: false });
const plan = (multiBranch: boolean) => ({ planDetails: { name: "Pro", nameAr: "Pro", gates: { multiBranch } } });

beforeEach(() => {
  server.sent = [];
  server.answer = async () => null;
  server.rows = {
    "branches:list": [airport, zarqa],
    "subscriptions:getMySubscription": plan(true),
    "memberships:list": { page: [person("u1", "Lina", "MANAGER"), person("u2", "Omar", "SALES")], isDone: true, continueCursor: "" },
  };
});
afterEach(cleanup);

const open = (name: string) => {
  const found = screen.getAllByRole("listitem").find((item) => item.querySelector("summary bdi")?.textContent === name);
  if (!found) throw new Error(`no row called ${name}`);
  fireEvent.click(found.querySelector("summary")!);
  return within(found);
};
const dialog = () => within(screen.getByRole("dialog"));
const press = (where: { getByRole: typeof screen.getByRole }, name: string) => fireEvent.click(where.getByRole("button", { name }));
const airportSent = {
  orgId: "org-a", id: "b1", name: "Airport Road", address: "Amman", phone: "0790000001",
  additionalPhones: ["0790000002", "0790000003"], managerId: "u-old", isActive: true,
};

test("closing asks first, then sends the whole record back with only its state changed", async () => {
  render(<BranchesPage />);
  press(open("Airport Road"), "Close the branch");
  expect(server.sent).toEqual([]);
  expect(dialog().getByText("Airport Road")).toBeTruthy();

  press(dialog(), "Close the branch");
  await waitFor(() => expect(server.sent).toEqual([["branches:update", { ...airportSent, isActive: false }]]));
});

test("a manager who is not in the loaded team stays chosen and is not dropped by saving", async () => {
  render(<BranchesPage />);
  press(open("Airport Road"), "Edit");
  const manager = dialog().getByRole<HTMLSelectElement>("combobox");
  expect(manager.selectedOptions[0]?.textContent).toBe("Sami");
  expect([...manager.options].map((option) => option.textContent)).toEqual(["No manager", "Sami", "Lina"]);

  fireEvent.change(dialog().getByLabelText(/^Phone/), { target: { value: "0791111111" } });
  press(dialog(), "Save");
  await waitFor(() => expect(server.sent).toEqual([["branches:update", { ...airportSent, phone: "0791111111" }]]));
});

test("a manager is chosen by id, and a branch without one is not shown the server's English word", async () => {
  render(<BranchesPage />);
  const row = open("Zarqa");
  expect(row.queryByText("Unassigned")).toBeNull();
  press(row, "Edit");
  fireEvent.change(dialog().getByRole("combobox"), { target: { value: "u1" } });
  press(dialog(), "Save");
  await waitFor(() => expect(server.sent[0]?.[1]).toMatchObject({ id: "b2", managerId: "u1", isActive: false }));
});

test("saving without a change sends nothing", async () => {
  render(<BranchesPage />);
  press(open("Airport Road"), "Edit");
  press(dialog(), "Save");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([]);
});

test("fields nobody touched go back as they are now, not as they were when the dialog opened", async () => {
  const page = render(<BranchesPage />);
  press(open("Airport Road"), "Edit");
  fireEvent.change(dialog().getByLabelText(/^Phone/), { target: { value: "0791111111" } });
  server.rows["branches:list"] = [{ ...airport, address: "Madaba", isActive: false }, zarqa];
  page.rerender(<BranchesPage />);
  press(dialog(), "Save");
  await waitFor(() =>
    expect(server.sent).toEqual([["branches:update", { ...airportSent, address: "Madaba", isActive: false, phone: "0791111111" }]]),
  );
});

test("a value typed back to what it was does not undo a colleague's change", async () => {
  const page = render(<BranchesPage />);
  press(open("Airport Road"), "Edit");
  const name = () => dialog().getByLabelText("Branch name");
  fireEvent.change(name(), { target: { value: "Airport" } });
  fireEvent.change(name(), { target: { value: "Airport Road" } });
  fireEvent.change(dialog().getByLabelText(/^Phone/), { target: { value: "0791111111" } });
  server.rows["branches:list"] = [{ ...airport, name: "Airport Road 2" }, zarqa];
  page.rerender(<BranchesPage />);
  press(dialog(), "Save");
  await waitFor(() =>
    expect(server.sent).toEqual([["branches:update", { ...airportSent, name: "Airport Road 2", phone: "0791111111" }]]),
  );
});

test("the edit dialog still works when the team cannot be loaded", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  server.rows["memberships:list"] = new Error("no permission");
  render(<BranchesPage />);
  press(open("Airport Road"), "Edit");
  expect(dialog().getByText(dictionaries.en.SetBranchTeamFailed)).toBeTruthy();
  fireEvent.change(dialog().getByLabelText("Branch name"), { target: { value: "Airport" } });
  press(dialog(), "Save");
  await waitFor(() => expect(server.sent).toEqual([["branches:update", { ...airportSent, name: "Airport" }]]));
});

test("without the plan there is no button that would be refused, and the branches stay in view", () => {
  server.rows["subscriptions:getMySubscription"] = plan(false);
  render(<BranchesPage />);
  expect(screen.getByRole("link", { name: "See the plans" }).getAttribute("href")).toBe("/org-a/settings/billing");
  expect(screen.queryByRole("button", { name: "Add a branch" })).toBeNull();
  expect(open("Airport Road").queryByRole("button")).toBeNull();
});

test("until the plan has answered the branches show and nothing is offered; when it cannot answer, it says so", () => {
  server.rows["subscriptions:getMySubscription"] = undefined;
  const page = render(<BranchesPage />);
  expect(open("Airport Road").getByText("0790000002")).toBeTruthy();
  open("Zarqa");
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link", { name: "See the plans" })).toBeNull();

  vi.spyOn(console, "error").mockImplementation(() => {});
  server.rows["subscriptions:getMySubscription"] = new Error("down");
  page.rerender(<BranchesPage />);
  expect(screen.getByText(dictionaries.en.SetBranchPlanUnknown)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Add a branch" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "See the plans" })).toBeNull();
});

test("starting with one branch is offered only without branches, and asks first", async () => {
  const page = render(<BranchesPage />);
  expect(screen.queryByRole("button", { name: "Start with a first branch" })).toBeNull();

  server.rows["branches:list"] = [];
  page.rerender(<BranchesPage />);
  press(screen, "Start with a first branch");
  expect(server.sent).toEqual([]);
  press(dialog(), "Make the branch");
  await waitFor(() => expect(server.sent).toEqual([["branches:migrateToDefaultBranch", { orgId: "org-a" }]]));
});

test("an empty list offers nothing until the plan has answered", () => {
  server.rows["branches:list"] = [];
  server.rows["subscriptions:getMySubscription"] = undefined;
  render(<BranchesPage />);
  expect(screen.queryByText(dictionaries.en.SetBranchesEmptyTitle)).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
});

test("a colleague's branch stops the open start dialog: everything would go into their branch", async () => {
  server.rows["branches:list"] = [];
  const page = render(<BranchesPage />);
  press(screen, "Start with a first branch");
  server.rows["branches:list"] = [zarqa];
  page.rerender(<BranchesPage />);
  expect(dialog().queryByRole("button", { name: "Make the branch" })).toBeNull();
  expect(dialog().getByText(dictionaries.en.SetBranchStartLateNote)).toBeTruthy();
  press(dialog(), "Go back");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([]);
});

test("the branch made by the start dialog itself is not taken for a colleague's", async () => {
  let done = (_: unknown) => {};
  server.answer = () => new Promise((resolve) => { done = resolve; });
  server.rows["branches:list"] = [];
  const page = render(<BranchesPage />);
  press(screen, "Start with a first branch");
  press(dialog(), "Make the branch");
  server.rows["branches:list"] = [{ ...zarqa, name: "Main Showroom" }];
  page.rerender(<BranchesPage />);
  expect(dialog().queryByText(dictionaries.en.SetBranchStartLateNote)).toBeNull();
  done(null);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});

test("a new branch is open unless closed is chosen", async () => {
  render(<BranchesPage />);
  const add = (name: string) => {
    press(screen, "Add a branch");
    fireEvent.change(dialog().getByLabelText("Branch name"), { target: { value: name } });
  };
  add("Salt");
  press(dialog(), "Add a branch");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  add("Irbid");
  fireEvent.click(dialog().getByLabelText("Closed"));
  press(dialog(), "Add a branch");
  await waitFor(() => expect(server.sent).toHaveLength(2));
  expect(server.sent.map(([, sent]) => [sent.name, sent.isActive])).toEqual([["Salt", true], ["Irbid", false]]);
});

test("spaces and empty lines around what was already there are not a change", async () => {
  const page = render(<BranchesPage />);
  press(open("Airport Road"), "Edit");
  const write = (label: string | RegExp, value: string) => fireEvent.change(dialog().getByLabelText(label), { target: { value } });
  write("Branch name", "Airport Road ");
  write(/^Address/, " Amman");
  write(/^Phone/, "0790000001 ");
  write(/^Other phones/, "0790000002\n0790000003\n");
  server.rows["branches:list"] = [
    { ...airport, name: "Airport", address: "Madaba", phone: "0795555555", additionalPhones: ["0790000002", "0790000003", "0790000004"] },
    zarqa,
  ];
  page.rerender(<BranchesPage />);
  press(dialog(), "Save");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([]);
});

test("a refused change stays in the dialog with what was typed, and is sent once however often it is pressed", async () => {
  let refuse = () => {};
  server.answer = () => new Promise((_, reject) => {
    refuse = () => reject(new ConvexError({ code: "ASSIGNED_USER_NOT_MEMBER", message: "The selected branch manager is not a member" }));
  });
  render(<BranchesPage />);
  press(open("Airport Road"), "Edit");
  fireEvent.change(dialog().getByLabelText("Branch name"), { target: { value: "Airport" } });
  press(dialog(), "Save");
  fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
  await waitFor(() => expect(server.sent).toHaveLength(1));

  refuse();
  expect((await dialog().findByRole("alert")).textContent).toContain(dictionaries.en.SetBranchManagerLeft);
  expect(dialog().getByLabelText<HTMLInputElement>("Branch name").value).toBe("Airport");
  expect(server.sent).toHaveLength(1);
});

test("two branches cannot get the same name", () => {
  render(<BranchesPage />);
  press(screen, "Add a branch");
  fireEvent.change(dialog().getByLabelText("Branch name"), { target: { value: " airport road " } });
  press(dialog(), "Add a branch");
  expect(dialog().getByRole("alert").textContent).toBe(dictionaries.en.SetListTakenName);
  expect(server.sent).toEqual([]);
});
