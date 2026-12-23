import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import TasksPage from "@/app/(dashboard)/[orgId]/tasks/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const NOW = Date.UTC(2026, 11, 22, 7);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Midnight in Amman on 22 December. */
const TODAY = Date.UTC(2026, 11, 21, 21);
const ALL = ["view:tasks", "create:tasks", "edit:tasks", "delete:tasks", "view:customers", "view:vehicles", "view:users"];

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  view: null as string | null,
  answers: {} as Record<string, unknown>,
  asked: [] as { name: string; args: Record<string, unknown> }[],
  sent: [] as { name: string; args: Record<string, unknown> }[],
  refuse: [] as string[],
  said: [] as string[],
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: Record<string, unknown> | "skip") => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    state.asked.push({ name, args });
    const answer = state.answers[name];
    return typeof answer === "function" ? answer(args) : answer;
  };
  const orThrow = (result: unknown) => {
    if (result instanceof Error) throw result;
    return result;
  };
  return {
    useQuery: (ref: never, args: never) => orThrow(read(ref, args)),
    useQueries: (queries: Record<string, { query: never; args: never }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)])),
    usePaginatedQuery: (ref: never, args: never) => {
      const rows = orThrow(read(ref, args)) as unknown[] | undefined;
      return { results: rows ?? [], status: rows ? "Exhausted" : "LoadingFirstPage", loadMore: () => {} };
    },
    useMutation: (ref: never) => async (args: Record<string, unknown>) => {
      const name = getFunctionName(ref);
      state.sent.push({ name, args });
      if (state.refuse.includes(name)) throw new Error("refused");
    },
  };
});
vi.mock("next/navigation", () => ({
  usePathname: () => "/org1/tasks",
  useSearchParams: () => new URLSearchParams(state.view ? { view: state.view } : {}),
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: "en",
    isRtl: false,
    t: (key: keyof typeof dictionaries.en) => dictionaries.en[key] ?? key,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: {
    success: (text: string) => state.said.push(text),
    error: (text: string) => state.said.push(text),
    warning: (text: string) => state.said.push(text),
  },
}));
vi.mock("@/components/customers/CustomerDetailsDialog", () => ({
  CustomerDetailsDialog: ({ customerId }: { customerId: string }) => <p>Customer {customerId}</p>,
}));

const task = (id: string, dueDate: number, facts: object = {}) => ({
  _id: id, _creationTime: 0, orgId: "org1", assignedTo: "me", title: `Task ${id}`, dueDate, status: "PENDING",
  assigneeName: "Rami", customerName: null, vehicleName: null, canOpenLead: false, ...facts,
});
const late = task("late", TODAY - HOUR, {
  assignedTo: "lina", assigneeName: "Lina", customerId: "c1", customerName: "Customer F", leadId: "lead1", canOpenLead: true,
});
const noon = task("noon", TODAY + 12 * HOUR, { priority: "HIGH", vehicleId: "v1", vehicleName: "2018 Hyundai Elantra" });
const tomorrow = task("tomorrow", TODAY + 35 * HOUR);
const summary = (lateCount: number, days: number[], start = TODAY) => ({
  late: { count: lateCount, capped: false },
  days: Array.from({ length: 7 }, (_, index) => ({ start: start + index * DAY, count: days[index] ?? 0, capped: false })),
  later: { count: 0, capped: false },
  laterStart: start + 7 * DAY,
});
const askedFor = (name: string) => state.asked.filter((one) => one.name === name).at(-1)?.args;
const row = (title: string) => screen.getByRole("button", { name: new RegExp(`^${title}`) }).closest("li")!;
const press = (name: string | RegExp, inside: HTMLElement = document.body) =>
  fireEvent.click(within(inside).getByRole("button", { name }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(state, {
    permissions: [...ALL], view: null, asked: [], sent: [], refuse: [], said: [],
    answers: {
      "memberships:getMyMembership": () => ({ userId: "me", permissions: state.permissions, isSystemOwnerRole: false }),
      "orgSettings:get": { timezone: "Asia/Amman" },
      "tasks:list": (args: { assignedTo?: string }) => (args.assignedTo ? [noon, tomorrow] : [late, noon, tomorrow]),
      "tasks:dueSummary": (() => {
        const mine = summary(0, [1, 1]), team = summary(1, [1, 1]);
        return (args: { assignedTo?: string }) => (args.assignedTo ? mine : team);
      })(),
      "memberships:list": [{ userId: "me", userName: "Rami" }, { userId: "lina", userName: "Lina" }],
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("a person's own tasks come first, and the team's are one press away", () => {
  render(<TasksPage />);
  expect(askedFor("tasks:list")).toMatchObject({ assignedTo: "me", status: "PENDING", byDue: true });
  expect(screen.getByRole("heading", { name: "You have 1 task today." })).toBeTruthy();
  expect(screen.queryByText("Task late")).toBeNull();
  press("The whole team");
  expect(askedFor("tasks:list")).toMatchObject({ assignedTo: undefined });
  expect(askedFor("tasks:dueSummary")).toMatchObject({ assignedTo: undefined });
  expect(screen.getByRole("heading", { name: "The team has 1 task today, and 1 late task." })).toBeTruthy();
  expect(screen.getByText(/Needed from/).textContent!.replace(/[\u2068\u2069]/g, "")).toBe("Needed from Lina: the late one first");
  expect(within(screen.getByRole("region", { name: /^Late/ })).getByText("Task late")).toBeTruthy();
});

test("finishing a task keeps what happened and can add the follow-up at the same hour", async () => {
  render(<TasksPage />);
  press("Done: Task noon");
  const dialog = screen.getByRole("dialog", { name: "Is it done?" });
  fireEvent.change(within(dialog).getByLabelText(/What happened/), { target: { value: " He will come " } });
  fireEvent.click(within(dialog).getByLabelText("In a week"));
  press("Done", dialog);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.sent).toEqual([
    { name: "tasks:update", args: { orgId: "org1", taskId: "noon", status: "COMPLETED", statusNote: "He will come" } },
    {
      name: "tasks:create",
      args: expect.objectContaining({ title: "Task noon", assignedTo: "me", vehicleId: "v1", priority: "HIGH", dueDate: noon.dueDate + 7 * DAY }),
    },
  ]);
  expect(state.said).toEqual(["Done, and the follow-up was added."]);
});

test("a follow-up that was not added is said, and the finished task is not called unsaved", async () => {
  state.refuse = ["tasks:create"];
  render(<TasksPage />);
  press("Done: Task noon");
  const dialog = screen.getByRole("dialog");
  fireEvent.click(within(dialog).getByLabelText("Tomorrow"));
  press("Done", dialog);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.said).toEqual(["The task is done, but the follow-up was not added. Add it as a new task."]);
});

test("a refused save keeps the dialog and what was typed", async () => {
  state.refuse = ["tasks:update"];
  render(<TasksPage />);
  press(/^Task noon/);
  press("No longer needed", row("Task noon"));
  const dialog = screen.getByRole("dialog", { name: "No longer needed?" });
  press("Remove it", dialog);
  expect((await within(dialog).findByRole("alert")).textContent).toBe("Write why.");
  expect(state.sent).toEqual([]);
  fireEvent.change(within(dialog).getByLabelText("Why?"), { target: { value: "He bought elsewhere" } });
  press("Remove it", dialog);
  await waitFor(() => expect(state.said).toEqual(["It was not saved. Try again."]));
  expect(within(dialog).getByLabelText<HTMLTextAreaElement>("Why?").value).toBe("He bought elsewhere");
  expect(state.sent[0].args).toEqual({ orgId: "org1", taskId: "noon", status: "CANCELLED", statusNote: "He bought elsewhere" });
});

test("changing the time needs a reason and sends the dealership's clock", async () => {
  render(<TasksPage />);
  press(/^Task noon/);
  press("Change the time", row("Task noon"));
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByLabelText("Which day?"), { target: { value: "2026-12-24" } });
  fireEvent.change(within(dialog).getByLabelText("What time?"), { target: { value: "16:30" } });
  fireEvent.change(within(dialog).getByLabelText("Why?"), { target: { value: "No answer" } });
  press("Change it", dialog);
  await waitFor(() => expect(state.sent).toHaveLength(1));
  expect(state.sent[0].args).toEqual({ orgId: "org1", taskId: "noon", dueDate: Date.UTC(2026, 11, 24, 13, 30), statusNote: "No answer" });
});

test("a new task starts with the person adding it and refuses an empty text", async () => {
  render(<TasksPage />);
  press("New task");
  const dialog = screen.getByRole("dialog", { name: "New task" });
  press("Add the task", dialog);
  expect((await within(dialog).findByRole("alert")).textContent).toBe("Write what has to be done.");
  fireEvent.change(within(dialog).getByLabelText("What has to be done?"), { target: { value: "Call Customer B" } });
  fireEvent.change(within(dialog).getByLabelText("Which day?"), { target: { value: "2026-12-23" } });
  fireEvent.change(within(dialog).getByLabelText("What time?"), { target: { value: "10:00" } });
  fireEvent.change(within(dialog).getByLabelText("Who does it?"), { target: { value: "lina" } });
  press("Add the task", dialog);
  await waitFor(() => expect(state.sent).toHaveLength(1));
  expect(state.sent[0]).toEqual({
    name: "tasks:create",
    args: { orgId: "org1", status: "PENDING", title: "Call Customer B", assignedTo: "lina", dueDate: Date.UTC(2026, 11, 23, 7) },
  });
});

test("an edit leaves a link this person may not see as it is, and never marks a task finished", async () => {
  state.permissions = ALL.filter((one) => one !== "view:customers");
  state.answers["tasks:list"] = [{ ...noon, customerId: "hidden" }];
  render(<TasksPage />);
  press(/^Task noon/);
  press("Edit or hand over", row("Task noon"));
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).queryByText(/About which customer/)).toBeNull();
  fireEvent.click(within(dialog).getByLabelText("No"));
  press("Save", dialog);
  await waitFor(() => expect(state.sent).toHaveLength(1));
  expect(state.sent[0].args).toEqual({ orgId: "org1", taskId: "noon", title: "Task noon", description: "", assignedTo: "me", priority: "MEDIUM" });
});

test("a finished task goes back on the list with a time and without its old note", async () => {
  state.view = "done";
  state.answers["tasks:finished"] = {
    rows: [task("old", TODAY - DAY, { status: "COMPLETED", closedAt: TODAY - HOUR, statusNote: "He agreed" })],
    capped: false,
  };
  render(<TasksPage />);
  expect(askedFor("tasks:finished")).toMatchObject({ assignedTo: "me", asOf: NOW });
  press(/^Task old/);
  expect(within(row("Task old")).getByText("He agreed")).toBeTruthy();
  press("Put it back on the list", row("Task old"));
  press("Put it back", screen.getByRole("dialog"));
  await waitFor(() => expect(state.sent).toHaveLength(1));
  expect(state.sent[0].args).toEqual({ orgId: "org1", taskId: "old", status: "PENDING", dueDate: Date.UTC(2026, 11, 22, 8), statusNote: "" });
});

test("someone who may only look sees no button that changes anything", () => {
  state.permissions = ["view:tasks"];
  render(<TasksPage />);
  press(/^Task noon/);
  expect(screen.queryByRole("button", { name: /Done|New task|Mark it done|Change the time|Edit|No longer|Delete|Contact/ })).toBeNull();
  expect(within(row("Task noon")).getByRole("button", { name: "What happened to it" })).toBeTruthy();
});

test("a lead or a customer opens only when the server says it may", () => {
  render(<TasksPage />);
  press("The whole team");
  press(/^Task late/);
  expect(within(row("Task late")).getByRole("link", { name: "Open the lead" }).getAttribute("href")).toBe("/org1/leads/lead1");
  press("Contact the customer", row("Task late"));
  expect(screen.getByText("Customer c1")).toBeTruthy();
});

test("counts that could not be read are said, and the tasks still show without days", () => {
  state.answers["tasks:dueSummary"] = new Error("too slow");
  render(<TasksPage />);
  expect(screen.getByRole("heading", { name: "We could not tell what is late and what is due today." })).toBeTruthy();
  expect(screen.getByText("Task noon")).toBeTruthy();
  expect(screen.queryByRole("region", { name: /^Today/ })).toBeNull();
  state.answers["tasks:dueSummary"] = summary(0, [1, 1]);
  vi.setSystemTime(NOW + 1000);
  press("Try again");
  expect(screen.getByRole("heading", { name: "You have 1 task today." })).toBeTruthy();
});

test("a list that could not be read is never shown as empty", () => {
  state.answers["tasks:list"] = new Error("too slow");
  render(<TasksPage />);
  expect(screen.getByRole("alert").textContent).toContain("The tasks could not be loaded.");
  expect(screen.queryByText("You have no open tasks.")).toBeNull();
});

test("a new day at the dealership is asked about by itself, with yesterday's answer on screen until then", () => {
  vi.useFakeTimers({ now: NOW });
  const first = summary(0, [1, 1]);
  const second = summary(1, [1], TODAY + DAY);
  let ready = false;
  state.answers["tasks:dueSummary"] = ({ asOf }: { asOf: number }) => (asOf < TODAY + DAY ? first : ready ? second : undefined);
  const page = render(<TasksPage />);
  act(() => vi.advanceTimersByTime(TODAY + DAY - NOW + 1000));
  expect(askedFor("tasks:dueSummary")!.asOf).toBeGreaterThanOrEqual(TODAY + DAY);
  expect(screen.getByRole("heading", { name: "You have 1 task today." })).toBeTruthy();
  ready = true;
  page.rerender(<TasksPage />);
  expect(screen.getByRole("heading", { name: "You have 1 task today, and 1 late task." })).toBeTruthy();
});

test("narrowing the list says how many match and gives the way back", () => {
  render(<TasksPage />);
  press("Urgent");
  expect(screen.getByText("1 task matches")).toBeTruthy();
  expect(screen.queryByText("Task tomorrow")).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "nothing like this" } });
  expect(screen.getByText("No task matches.")).toBeTruthy();
  press("Show them all");
  expect(screen.getByText("Task tomorrow")).toBeTruthy();
});
