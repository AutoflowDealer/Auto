/** Adding and changing a lead: what is asked for, what is sent, and what a role may see. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { AddLeadDialog, EditLeadDialog } from "./LeadDialog";
import type { Lead } from "./leadView";
import { useLeadEditor } from "./useLeadEditor";
import { useLeadPage, type LeadPage } from "./useLeadReads";

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  sources: null as { _id: string; label: string }[] | null | undefined,
  open: null as unknown,
  sent: [] as { name: string; args: unknown }[],
  fail: "",
  closed: 0,
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: unknown) => {
      if (args === "skip") return undefined;
      switch (getFunctionName(ref)) {
        case "organizations:listMine": return [{ _id: "org1", name: "Synthetic Dealer" }];
        case "memberships:getMyMembership": return { userId: "me", roleName: "Synthetic", permissions: state.permissions };
        case "orgLeadSources:list": throw new Error("Synthetic backend view:settings refusal");
        case "orgLeadSources:listForLeads": return state.sources;
        case "leads:checkExistingOpenLead": return state.open;
        case "customers:selectorOptions": return [{ _id: "c1", firstName: "Dana", lastName: "Omar", phone: "+962 7 0000 0014" }];
        case "vehicles:selectorOptions": return [
          { _id: "v1", year: 2021, make: "Kia", model: "K5", status: "AVAILABLE" },
          { _id: "v2", year: 2020, make: "Kia", model: "Rio", status: "SOLD" },
        ];
        case "orgCustomFields:list": return [];
        default: return null;
      }
    },
    useQueries: () => ({}),
    usePaginatedQuery: () => ({ results: [{ userId: "me", userName: "Rami" }, { userId: "lina", userName: "Lina" }], status: "Exhausted", loadMore: () => {} }),
    useMutation: (ref: never) => async (args: unknown) => {
      const name = getFunctionName(ref);
      state.sent.push({ name, args });
      if (name === state.fail) throw new Error("Synthetic failure");
      return name === "customers:create" ? "new-customer" : "new-lead";
    },
  };
});
vi.mock("next/navigation", () => ({ useParams: () => ({ orgId: "org1" }), usePathname: () => "/org1/leads", useRouter: () => ({ replace: () => {}, push: () => {} }) }));

const lead: Lead = {
  id: "l1" as Id<"leads">, customerId: "c9" as Id<"customers">, name: "Omar", car: null, seller: { id: "gone" as Id<"users">, name: "Samer" },
  stage: "INTERESTED", source: "Instagram DM", note: "Old note", addedAt: 1, workedAt: 1,
};
function Dialog({ edit }: { edit?: Lead }) {
  const page = useLeadPage();
  return page && <Opened page={page} edit={edit} />;
}
function Opened({ page, edit }: { page: LeadPage; edit?: Lead }) {
  const shared = { page, editor: useLeadEditor(page), onClose: () => void state.closed++ };
  return edit ? <EditLeadDialog {...shared} lead={edit} /> : <AddLeadDialog {...shared} />;
}
const ui = (edit?: Lead) => <OrgProvider><LanguageProvider><Dialog edit={edit} /></LanguageProvider></OrgProvider>;
const show = (edit?: Lead) => render(ui(edit));
const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const write = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const options = (label: string) => within(screen.getByLabelText(label)).getAllByRole("option").map(({ textContent }) => textContent);

beforeEach(() => {
  Object.assign(state, {
    permissions: ["view:leads", "create:leads", "edit:leads", "view:customers", "create:customers", "view:vehicles", "view:users"],
    sources: null, open: null, sent: [], fail: "", closed: 0,
  });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("someone on file, their car and their salesperson go in one new lead", async () => {
  show();
  write("Customer", "Dana");
  fireEvent.click(await screen.findByRole("button", { name: /Dana Omar/ }));
  write(/Which car/, "Kia");
  expect(await screen.findByRole("button", { name: /Kia K5/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Kia K5/ }));
  write("How they reached us", "Phone");
  write("Salesperson", "lina");
  write(/Note/, "  Call tomorrow  ");
  press("Add");
  await waitFor(() => expect(state.closed).toBe(1));
  expect(state.sent).toEqual([
    { name: "leads:create", args: { orgId: "org1", customerId: "c1", vehicleId: "v1", assignedUserId: "lina", source: "Phone", stage: "NEW", notes: "Call tomorrow" } },
  ]);
});

test("someone new is put on file once, also when the lead has to be tried again", async () => {
  show();
  press("Not on file? Write the name");
  press("Add");
  await screen.findByRole("button", { name: "Add" });
  expect(screen.getAllByRole("alert").length).toBe(3);
  write("First name", "Sara");
  write("Last name", "Ali");
  write("How they reached us", "Phone");
  state.fail = "leads:create";
  press("Add");
  await waitFor(() => expect(state.sent).toHaveLength(2));
  state.fail = "";
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add" }).disabled).toBe(false));
  press("Add");
  await waitFor(() => expect(state.closed).toBe(1));
  expect(state.sent.map(({ name }) => name)).toEqual(["customers:create", "leads:create", "leads:create"]);
  expect(state.sent[2].args).toMatchObject({ customerId: "new-customer" });
});

test("a number that is on file offers that person instead", () => {
  show();
  press("Not on file? Write the name");
  const phone = screen.getByLabelText(/Phone/);
  fireEvent.change(phone, { target: { value: "0700000014" } });
  fireEvent.blur(phone);
  press("It is them");
  expect(screen.getByText("Dana Omar")).toBeTruthy();
});

test("an edit sends only what was changed in it, and keeps a salesperson who is not in the list", async () => {
  const view = show(lead);
  expect(options("Salesperson")).toContain("Samer");
  // A colleague gave the lead to someone else meanwhile. This edit is not about that.
  view.rerender(ui({ ...lead, seller: { id: "lina" as Id<"users">, name: "Lina" }, source: "Phone" }));
  write(/Note/, "New note");
  press("Save");
  await waitFor(() => expect(state.closed).toBe(1));
  expect(state.sent).toEqual([{ name: "leads:update", args: { orgId: "org1", leadId: "l1", customerId: undefined, source: undefined, assignedUserId: undefined, notes: "New note" } }]);
});

test("Reception adds a lead with the dealership's own ways in, without the settings permission", () => {
  const reception = DEFAULT_ROLE_TEMPLATES.find(({ name }) => name === "RECEPTION")!;
  expect(reception.permissions).not.toContain("view:settings");
  state.permissions = [...reception.permissions];
  state.sources = [{ _id: "s1", label: "Synthetic configured channel" }];
  show();
  expect(options("How they reached us")).toEqual(["Choose", "Synthetic configured channel"]);
});

test.each([
  ["every way in switched off gives none", [], 0],
  ["while they load there are none", undefined, 0],
  ["a dealership that never set them up has the usual ones", null, 8],
])("%s", (_, sources, count) => {
  state.sources = sources;
  show();
  expect(within(screen.getByLabelText("How they reached us")).queryAllByRole("option")).toHaveLength(count);
});

test("the way in the lead already has stays a choice, whoever wrote it", () => {
  state.sources = [{ _id: "s1", label: "Phone" }];
  show(lead);
  expect(screen.getByLabelText<HTMLSelectElement>("How they reached us").value).toBe("Instagram DM");
});

test.each([
  ["view:customers", "Customer"],
  ["view:vehicles", /Which car/],
  ["view:users", "Salesperson"],
])("without %s the form works and does not ask for it", (permission, label) => {
  state.permissions = state.permissions.filter((one) => one !== permission);
  show();
  expect(screen.getByRole("dialog")).toBeTruthy();
  expect(screen.queryByLabelText(label)).toBeNull();
});
