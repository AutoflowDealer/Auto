/**
 * SCRUM-1207: the kinds of customer work, on the lead sources page. Hiding or deleting one takes it
 * from the finance companies that accept it, and stops a company left with nobody: the owner has to
 * know which before saying yes, and must have a way to put it right after.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import SourcesPage from "@/app/(dashboard)/[orgId]/settings/lead-sources/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const server = vi.hoisted(() => ({
  rows: {} as Record<string, unknown>,
  sent: [] as [string, Record<string, unknown>][],
  answer: async (): Promise<unknown> => null,
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useQuery: (ref: never) => {
      const rows = server.rows[getFunctionName(ref)];
      if (rows instanceof Error) throw rows;
      return rows;
    },
    useMutation: (ref: never) => (args: Record<string, unknown>) => {
      server.sent.push([getFunctionName(ref), args]);
      return server.answer();
    },
  };
});
vi.mock("next/navigation", () => ({ usePathname: () => "/org-a/settings/lead-sources" }));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org-a" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: string) => (dictionaries.en as Record<string, string>)[key] ?? key,
  }),
}));

const words = dictionaries.en;
const company = (name: string, acceptedStatuses: string[], isActive = true) => ({
  _id: name, name, isActive, acceptedStatuses, editRevision: 1, profitRate: 4, maxTermMonths: 72, gracePeriodMonths: 0,
});

beforeEach(() => {
  server.sent = [];
  server.answer = async () => null;
  server.rows = {
    "orgLeadSources:list": [{ _id: "radio", label: "Radio", order: 0, isActive: true }],
    "orgCustomerStatuses:list": [
      { _id: "army", label: "Army", order: 0, isActive: true },
      { _id: "taxi", label: "Taxi", order: 1, isActive: true },
    ],
    "finance:listCompanies": [company("OnlyArmy", ["army"]), company("Both", ["army", "taxi"]), company("Everyone", [])],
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
const press = (where: { getByRole: typeof screen.getByRole }, name: string) => fireEvent.click(where.getByRole("button", { name }));
const plain = (text: string | null | undefined) => text?.replace(/[\u2068\u2069]/g, "") ?? "";
/** One of the words with its names filled in. */
const said = (sentence: string, names: string) => sentence.replace("{names}", names).replace("{name}", names);

test.each([[words.SetListHide], [words.SetListDelete]])("%s: names the companies before saving, and never 'everyone' ones", (button) => {
  render(<SourcesPage />);
  press(row("Army"), button);
  const note = plain(screen.getByRole("dialog").textContent);
  expect(note).toContain(said(words.KindWillStop, "OnlyArmy"));
  expect(note).toContain(said(words.KindWillLose, "Both"));
  expect(note).not.toContain("Everyone");
  expect(server.sent).toEqual([]);
});

test("while the companies load, the dialog says it could not check", () => {
  server.rows["finance:listCompanies"] = undefined;
  render(<SourcesPage />);
  press(row("Army"), words.SetListDelete);
  expect(dialog().getByText(new RegExp(words.KindCompaniesUnknown))).toBeTruthy();
});

test("the companies the server stopped are named after, with a way to say who they accept", async () => {
  const page = render(<SourcesPage />);
  press(row("Army"), words.SetListDelete);
  server.answer = async () => {
    server.rows["finance:listCompanies"] = [company("OnlyArmy", [], false), company("Both", ["taxi"])];
    server.rows["orgCustomerStatuses:list"] = [{ _id: "taxi", label: "Taxi", order: 1, isActive: true }];
    return { updatedCompanies: ["OnlyArmy", "Both"], deactivatedCompanies: ["OnlyArmy"] };
  };
  press(dialog(), words.SetListDelete);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent).toEqual([["orgCustomerStatuses:remove", { orgId: "org-a", statusId: "army" }]]);
  const text = plain(document.body.textContent);
  expect(text).toContain(said(words.KindStopped, "OnlyArmy"));
  expect(text).toContain(said(words.KindLost, "Both"));

  fireEvent.click(screen.getByRole("button", { name: /OnlyArmy/ }));
  fireEvent.click(dialog().getByLabelText(words.FinCoWhoEveryone));
  server.answer = async () => {
    server.rows["finance:listCompanies"] = [company("OnlyArmy", []), company("Both", ["taxi"])];
    return null;
  };
  press(dialog(), words.FinCoBringBack);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(server.sent[1][1]).toMatchObject({ id: "OnlyArmy", isActive: true, acceptedStatuses: [], expectedEditRevision: 1 });
  page.rerender(<SourcesPage />);
  expect(plain(document.body.textContent)).not.toContain(said(words.KindStopped, "OnlyArmy"));
});

test.each([
  ["was stopped before", false],
  ["is in use", true],
])("a stopped company whose name another one has, which %s, is never opened from here", async (_, isActive) => {
  const twin = { ...company("OnlyArmy", isActive ? ["taxi"] : [], isActive), _id: "twin" };
  server.rows["finance:listCompanies"] = [twin, company("OnlyArmy", ["army"])];
  render(<SourcesPage />);
  press(row("Army"), words.SetListHide);
  server.answer = async () => {
    server.rows["finance:listCompanies"] = [twin, company("OnlyArmy", [], false)];
    return { updatedCompanies: ["OnlyArmy"], deactivatedCompanies: ["OnlyArmy"] };
  };
  press(dialog(), words.SetListHide);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(plain(document.body.textContent)).toContain(said(words.KindStopped, "OnlyArmy"));
  expect(screen.queryByRole("button", { name: /OnlyArmy/ })).toBeNull();
  expect(screen.getByRole("link", { name: words.KindToCompanies }).getAttribute("href")).toBe("/org-a/settings/finance");
});

test("an empty list offers the ready one, and hiding the last shown kind warns", async () => {
  const page = render(<SourcesPage />);
  server.rows["orgCustomerStatuses:list"] = [{ _id: "army", label: "Army", order: 0, isActive: true }];
  page.rerender(<SourcesPage />);
  press(row("Army"), words.SetListHide);
  expect(dialog().getByText(new RegExp(words.KindLastShown.slice(0, 25)))).toBeTruthy();
  press(dialog(), words.WorkBack);

  server.rows["orgCustomerStatuses:list"] = [];
  page.rerender(<SourcesPage />);
  press(screen, words.SetSourcesUseReady);
  await waitFor(() => expect(server.sent).toEqual([["orgCustomerStatuses:seed", { orgId: "org-a" }]]));
});

test("the kinds of work failing to load leaves the sources on the page", () => {
  server.rows["orgCustomerStatuses:list"] = new Error("down");
  const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
  render(<SourcesPage />);
  expect(row("Radio")).toBeTruthy();
  expect(screen.getByText(words.KindFailed)).toBeTruthy();
  quiet.mockRestore();
});
