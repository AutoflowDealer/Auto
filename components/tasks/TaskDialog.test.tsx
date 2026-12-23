/**
 * SCRUM-1207: a dialog left open must not write an old priority back. An update carries `priority` only when the person
 * changed it in this dialog, whatever a colleague saved meanwhile. Real dialog and fields; only the language is replaced.
 */
import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { Id } from "@/convex/_generated/dataModel";
import { TaskDialog } from "./TaskDialog";
import type { Task } from "./taskDays";
import type { TaskEdit } from "./useTaskQueue";

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ locale: "en", isRtl: false, t: (key: string) => key }),
}));

const me = "user_1" as Id<"users">;
const task = {
  _id: "task_1", _creationTime: 1, orgId: "org_1", assignedTo: me, title: "Call", dueDate: 1_800_000_000_000,
  status: "PENDING", priority: "LOW", assigneeName: "Rami", customerName: null, vehicleName: null, canOpenLead: false,
} as unknown as Task;
const access = { create: true, edit: true, remove: false, customers: false, vehicles: false, people: false };
const edited = vi.fn<(task: Task, edit: TaskEdit) => Promise<boolean>>(async () => true);

const dialog = (current: Task) => (
  <TaskDialog
    orgId={"org_1" as Id<"organizations">}
    task={current}
    me={me}
    timeZone="Asia/Amman"
    access={access}
    onAdd={async () => true}
    onEdit={edited}
    onClose={() => {}}
  />
);

async function save() {
  fireEvent.click(screen.getByRole("button", { name: "WorkSave" }));
  await waitFor(() => expect(edited).toHaveBeenCalledTimes(1));
  return edited.mock.calls[0][1];
}

afterEach(() => {
  cleanup();
  edited.mockClear();
});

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
  fireEvent.click(screen.getByLabelText("WorkYes"));

  expect((await save()).priority).toBe("HIGH");
});
