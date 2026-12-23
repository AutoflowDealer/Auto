import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { toast } from "@/components/ui/sonner";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getCodedErrorMessage } from "@/lib/errors";
import type { Task } from "./taskDays";

export type TaskAction = "done" | "move" | "drop" | "reopen" | "edit" | "history" | "delete" | "contact";
export type OpenDialog = { kind: "create" } | { kind: TaskAction; task: Task };

/** What a person may do here. Each is checked again by the server. */
export type TaskAccess = Readonly<{
  create: boolean;
  edit: boolean;
  remove: boolean;
  customers: boolean;
  vehicles: boolean;
  people: boolean;
}>;

export type NewTask = Readonly<{
  title: string;
  description?: string;
  assignedTo: Id<"users">;
  dueDate: number;
  priority?: Task["priority"];
  customerId?: Id<"customers">;
  vehicleId?: Id<"vehicles">;
}>;

/** What an edit changed. What is left out stays as it is now, whoever changed it since; null removes a link. */
export type TaskEdit = Readonly<{
  title?: string;
  description?: string;
  assignedTo?: Id<"users">;
  priority?: Task["priority"];
  customerId?: Id<"customers"> | null;
  vehicleId?: Id<"vehicles"> | null;
}>;

/** Every way a task is changed from this page. Each says how it went, and returns whether it was saved. */
export function useTaskChanges(orgId: Id<"organizations">) {
  const { t } = useLanguage();
  const createTask = useMutation(api.tasks.create);
  const updateTask = useMutation(api.tasks.update);
  const softDeleteTask = useMutation(api.tasks.softDelete);

  async function save(change: () => Promise<unknown>, said: string, undo?: () => void): Promise<boolean> {
    try {
      await change();
    } catch (error) {
      toast.error(getCodedErrorMessage(error, t) ?? t("WorkSaveFailed"));
      return false;
    }
    toast.success(t(said), undo && { action: { label: t("WorkUndo"), onClick: undo } });
    return true;
  }

  /** Back on the list, at its own time unless another one was chosen. Its last note stays with it. */
  const reopen = (task: Task, dueDate?: number) =>
    save(
      () => updateTask({ orgId, taskId: task._id, status: "PENDING", ...(dueDate !== undefined && { dueDate }) }),
      "WorkSaidBack",
    );

  /**
   * An empty `note` is not sent, so what was written before stays with the task.
   * The follow-up is a second task. If only that one fails the first is still done, and that is what is said.
   */
  async function finish(task: Task, note: string, followUpAt: number | null): Promise<boolean> {
    const done = () => updateTask({ orgId, taskId: task._id, status: "COMPLETED", ...(note && { statusNote: note }) });
    if (followUpAt === null) return save(done, "WorkSaidDone", () => void reopen(task));
    try {
      await done();
    } catch (error) {
      toast.error(getCodedErrorMessage(error, t) ?? t("WorkSaveFailed"));
      return false;
    }
    try {
      await createTask({
        orgId,
        status: "PENDING",
        title: task.title,
        description: task.description,
        assignedTo: task.assignedTo,
        dueDate: followUpAt,
        priority: task.priority,
        communicationMethod: task.communicationMethod,
        customerId: task.customerId,
        leadId: task.leadId,
        vehicleId: task.vehicleId,
      });
      toast.success(t("WorkSaidDoneAndNext"));
    } catch (error) {
      console.error(error);
      toast.warning(t("WorkSaidDoneNoNext"));
    }
    return true;
  }

  return {
    finish,
    add: ({ title, description, assignedTo, dueDate, priority, customerId, vehicleId }: NewTask) =>
      save(
        () =>
          createTask({ orgId, status: "PENDING", title, description, assignedTo, dueDate, priority, customerId, vehicleId }),
        "WorkSaidAdded",
      ),
    edit: (task: Task, changed: TaskEdit) =>
      save(() => updateTask({ orgId, taskId: task._id, ...changed }), "WorkSaidSaved"),
    move: (task: Task, dueDate: number, why: string) =>
      save(() => updateTask({ orgId, taskId: task._id, dueDate, statusNote: why }), "WorkSaidMoved"),
    drop: (task: Task, why: string) =>
      save(() => updateTask({ orgId, taskId: task._id, status: "CANCELLED", statusNote: why }), "WorkSaidDropped"),
    reopen,
    remove: (task: Task) => save(() => softDeleteTask({ orgId, taskId: task._id }), "WorkSaidDeleted"),
  };
}

/** Which dialog is open, and about which task. */
export function useOpenDialog() {
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  return { dialog, open: setDialog, close: () => setDialog(null) };
}
