/**
 * SCRUM-1207: the lead stages, lead sources and valuation companies pages. Real pages, dialogs and
 * English words; only the server is replaced.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import StagesPage from "@/app/(dashboard)/[orgId]/settings/pipeline/page";
import SourcesPage from "@/app/(dashboard)/[orgId]/settings/lead-sources/page";
import CompaniesPage from "@/app/(dashboard)/[orgId]/settings/valuation-companies/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: never) => server.rows[getFunctionName(ref)],
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/pipeline" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
  }),
}));

const stage = (stageKey: string, label: string, order: number, isActive = true) => ({
  _id: stageKey, stageKey, label, order, isActive, color: "#123456",
});
const source = (label: string, order: number, isActive = true) => ({ _id: label, label, order, isActive });

beforeEach(() => {
  server.sent = [];
  server.answer = async () => null;
  server.rows = {
    "orgPipelineStages:list": [
      stage("NEW", "New", 0), stage("WON", "Won", 1), stage("CONTACTED", "Contacted", 2),
      stage("INTERESTED", "Keen", 3, false), stage("LOST", "Lost", 4, false),
    ],
    "orgLeadSources:list": [source("Radio", 0), source("Friends", 1, false)],
    "orgValuationCompanies:list": [{ _id: "c1", name: "Bandar", isActive: true }],
  };
});
afterEach(cleanup);

const row = (name: string) => {
  const found = screen.getAllByRole("listitem").find((item) => item.querySelector("summary bdi")?.textContent === name);
  if (!found) throw new Error(`no row called ${name}`);
  fireEvent.click(found.querySelector("summary")!);
  return within(found);
};
const dialog = () => within(screen.getByRole("dialog"));
const press = (where: { getByRole: typeof screen.getByRole }, name: string) =>
  fireEvent.click(where.getByRole("button", { name }));

test("hiding a source asks first, names it, and warns that it is the last one shown", async () => {
  render(<SourcesPage />);
  press(row("Radio"), "Hide");
  expect(server.sent).toEqual([]);
  expect(dialog().getByText("Radio")).toBeTruthy();
  expect(dialog().getByText(/the only one shown/)).toBeTruthy();

  press(dialog(), "Hide");
  await waitFor(() =>
    expect(server.sent).toEqual([["orgLeadSources:update", { orgId: "org-a", sourceId: "Radio", isActive: false }]]),
  );
});

test("a refused deletion says why in the dialog and deletes nothing twice", async () => {
  let refuse = () => {};
  server.answer = () => new Promise((_, reject) => { refuse = () => reject(new ConvexError("Not allowed here.")); });
  render(<CompaniesPage />);
  press(row("Bandar"), "Delete");
  expect(server.sent).toEqual([]);
  press(dialog(), "Delete");
  fireEvent.submit(screen.getByRole("dialog").querySelector("form")!);
  expect(server.sent).toHaveLength(1);

  refuse();
  expect((await dialog().findByRole("alert")).textContent).toContain("Not allowed here.");
});

test("showing again is saved once, however often it is pressed", async () => {
  let done = (_: unknown) => {};
  server.answer = () => new Promise((resolve) => { done = resolve; });
  render(<SourcesPage />);
  const friends = row("Friends");
  press(friends, "Show again");
  press(friends, dictionaries.en.WorkSaving);
  expect(server.sent).toEqual([["orgLeadSources:update", { orgId: "org-a", sourceId: "Friends", isActive: true }]]);
  done(null);
  await waitFor(() => expect(friends.getByRole("button", { name: "Show again" })).toBeTruthy());
});

test("moving an open stage sends every stage, and the finished ones keep their places", async () => {
  render(<StagesPage />);
  press(row("Keen"), "Move");
  fireEvent.change(dialog().getByRole("combobox"), { target: { value: "first" } });
  press(dialog(), "Move it");
  await waitFor(() =>
    expect(server.sent).toEqual([
      ["orgPipelineStages:reorder", { orgId: "org-a", orderedIds: ["INTERESTED", "WON", "NEW", "CONTACTED", "LOST"] }],
    ]),
  );
});

test("the first and the finished stages are never offered for hiding, but a hidden one can come back", () => {
  render(<StagesPage />);
  for (const name of ["New", "Bought"]) expect(row(name).queryByRole("button", { name: "Hide" })).toBeNull();
  const lost = row("Did not buy");
  expect(lost.queryByRole("button", { name: "Move" })).toBeNull();
  press(lost, "Show again");
  expect(server.sent).toEqual([["orgPipelineStages:update", { orgId: "org-a", stageId: "LOST", isActive: true }]]);
  expect(row("We spoke").getByRole("button", { name: "Hide" })).toBeTruthy();
});

test("a colour of their own is kept until another is chosen", async () => {
  render(<StagesPage />);
  press(row("New"), "Change colour");
  expect(dialog().getByLabelText<HTMLInputElement>("As it is now").checked).toBe(true);
  press(dialog(), "Save the colour");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([]);

  press(row("New"), "Change colour");
  fireEvent.click(dialog().getByLabelText("Green"));
  press(dialog(), "Save the colour");
  await waitFor(() =>
    expect(server.sent).toEqual([["orgPipelineStages:update", { orgId: "org-a", stageId: "NEW", color: "#2c664c" }]]),
  );
});

test("a stage cannot take a ready name that the page would show as another one", async () => {
  render(<StagesPage />);
  press(row("We spoke"), "Rename");
  fireEvent.change(dialog().getByRole("textbox"), { target: { value: "Interested" } });
  press(dialog(), "Save the name");
  expect(await dialog().findByRole("alert")).toBeTruthy();
  expect(dialog().getByRole<HTMLInputElement>("textbox").value).toBe("Interested");
  expect(server.sent).toEqual([]);

  fireEvent.change(dialog().getByRole("textbox"), { target: { value: "First call" } });
  press(dialog(), "Save the name");
  await waitFor(() =>
    expect(server.sent).toEqual([["orgPipelineStages:update", { orgId: "org-a", stageId: "CONTACTED", label: "First call" }]]),
  );
});

test.each([
  ["Rename", "Save the name"],
  ["Move", "Move it"],
])("%s: a row a colleague deleted meanwhile keeps its dialog, and the refusal is said there", async (open, save) => {
  server.answer = async () => {
    throw new ConvexError("Lead source not found.");
  };
  const page = render(<SourcesPage />);
  press(row("Radio"), open);
  if (open === "Rename") fireEvent.change(dialog().getByRole("textbox"), { target: { value: "Radio ad" } });
  else fireEvent.change(dialog().getByRole("combobox"), { target: { value: "Friends" } });

  server.rows["orgLeadSources:list"] = [source("Friends", 1)];
  page.rerender(<SourcesPage />);
  expect(dialog().getByText("Radio")).toBeTruthy();
  press(dialog(), save);
  expect((await dialog().findByRole("alert")).textContent).toContain("Lead source not found.");
});

test("a row a colleague deleted after it was sent to the top still gets the refusal", async () => {
  server.answer = async () => {
    throw new ConvexError("Lead source not found.");
  };
  server.rows["orgLeadSources:list"] = [source("Radio", 0), source("Friends", 1)];
  const page = render(<SourcesPage />);
  press(row("Friends"), "Move");
  fireEvent.change(dialog().getByRole("combobox"), { target: { value: "first" } });

  server.rows["orgLeadSources:list"] = [source("Radio", 0)];
  page.rerender(<SourcesPage />);
  press(dialog(), "Move it");
  expect((await dialog().findByRole("alert")).textContent).toContain("Lead source not found.");
});

test("the first company added keeps its dialog until the server has answered", async () => {
  server.rows["orgValuationCompanies:list"] = [];
  let done = (_: unknown) => {};
  server.answer = () => new Promise((resolve) => { done = resolve; });
  const page = render(<CompaniesPage />);
  press(screen, "Add a company");
  fireEvent.change(dialog().getByRole("textbox"), { target: { value: " Tamkeen " } });
  press(dialog(), "Add a company");
  expect(server.sent).toEqual([["orgValuationCompanies:create", { orgId: "org-a", name: "Tamkeen" }]]);

  server.rows["orgValuationCompanies:list"] = [{ _id: "c2", name: "Tamkeen", isActive: true }];
  page.rerender(<CompaniesPage />);
  expect(dialog().getByRole<HTMLInputElement>("textbox").value).toBe(" Tamkeen ");
  // The name now on the list is its own.
  expect(dialog().queryByRole("alert")).toBeNull();
  done(null);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
});
