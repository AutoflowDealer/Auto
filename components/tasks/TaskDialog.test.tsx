/**
 * SCRUM-1207: a dialog left open must not write an old priority back. An update carries `priority` only when the person
 * changed it in this dialog. Real dialog and LanguageProvider; the Convex hooks, org context and picker fields are replaced.
 */
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Doc } from "@/convex/_generated/dataModel";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { TaskDialog } from "./TaskDialog";

const fixture = vi.hoisted(() => ({ mutate: vi.fn(async () => undefined) }));

vi.mock("convex/react", () => ({
  useQuery: () => [],
  usePaginatedQuery: () => ({ results: [], status: "Exhausted" }),
  useMutation: () => fixture.mutate,
}));
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org_1" }) }));
vi.mock("@/components/ui/sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("./TaskFields", () => ({
  DueField: () => null,
  TaskLookup: () => null,
  TaskChoice: (props: { label: string; value?: string; change: (value: string) => void; options: [string, string][] }) => (
    <select aria-label={props.label} value={props.value} onChange={(event) => props.change(event.target.value)}>
      {props.options.map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  ),
}));

beforeEach(() => {
  fixture.mutate.mockClear();
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const task = {
  _id: "task_1", _creationTime: 1, orgId: "org_1", assignedTo: "user_1", title: "Call", dueDate: 1_800_000_000_000,
  status: "PENDING", priority: "LOW",
} as unknown as Doc<"tasks">;

const dialog = (current: Doc<"tasks">) => (
  <LanguageProvider>
    <TaskDialog open onOpenChange={() => undefined} task={current} />
  </LanguageProvider>
);

async function save() {
  fireEvent.submit(document.getElementById("task-editor")!);
  await waitFor(() => expect(fixture.mutate).toHaveBeenCalledTimes(1));
  return (fixture.mutate.mock.calls[0] as unknown as [{ title: string; priority?: string }])[0];
}

test("an edit of the title sends no priority, even after someone else changed it", async () => {
  const view = render(dialog(task));
  view.rerender(dialog({ ...task, priority: "HIGH" }));
  fireEvent.change(screen.getByDisplayValue("Call"), { target: { value: "Call again" } });

  const sent = await save();
  expect(sent.title).toBe("Call again");
  expect(sent.priority).toBeUndefined();
});

test("a priority changed in the dialog is sent", async () => {
  render(dialog(task));
  fireEvent.change(screen.getByRole("combobox", { name: "Priority" }), { target: { value: "MEDIUM" } });

  expect((await save()).priority).toBe("MEDIUM");
});
