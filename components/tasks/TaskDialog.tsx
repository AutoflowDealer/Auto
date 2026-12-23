"use client";
import { useState, type ReactNode } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ChoiceField, FindField, NoteField, SelectField, TextField, WhenFields } from "./TaskFields";
import { WorkDialog } from "./WorkDialog";
import { instantOf, nextHour, type Task } from "./taskDays";
import { taskSchema } from "./task.schema";
import { whenProblem } from "./taskWords";
import type { NewTask, TaskAccess, TaskEdit } from "./useTaskQueue";

type OrgId = Id<"organizations">;
type Person = { id: Id<"users">; name: string };
type Linked<T extends "customers" | "vehicles"> = { id: Id<T>; name: string } | null;

/** The rest of the team, for someone who may see it. The form works without it. */
export function OtherPeople({ orgId, known, children }: {
  orgId: OrgId;
  known: readonly Person[];
  children: (people: readonly Person[]) => ReactNode;
}) {
  const { results } = usePaginatedQuery(api.memberships.list, { orgId }, { initialNumItems: 100 });
  const others = results.map(({ userId, userName }) => ({ id: userId, name: userName }));
  return children([...known, ...others.filter(({ id }) => !known.some((person) => person.id === id))]);
}

/** The search did not work. What was chosen before stays chosen. */
export function FindFailed({ label }: { label: string }) {
  const { t } = useLanguage();
  return (
    <div role="alert">
      <p className="mb-1.5 font-bold">{label}</p>
      <p className="text-[0.9375rem] text-(--show-amber-text)">{t("WorkFindFailed")}</p>
    </div>
  );
}

/** What another form may say differently about a field that finds a record. */
type FindProps = Readonly<{ label?: string; required?: boolean; error?: string; wide?: boolean }>;

export function CustomerField({ orgId, chosen, onChoose, ...field }: FindProps & {
  orgId: OrgId;
  chosen: Linked<"customers">;
  onChoose: (customer: Linked<"customers">) => void;
}) {
  const { t } = useLanguage();
  const [asked, setAsked] = useState("");
  const customers = useQuery(api.customers.selectorOptions, asked ? { orgId, search: asked } : "skip");
  const found = customers?.map((one) => ({ id: one._id, name: `${one.firstName} ${one.lastName}`.trim(), detail: one.phone }));
  return (
    <FindField
      label={t("WorkAboutCustomer")}
      {...field}
      placeholder={t("WorkFindCustomer")}
      chosen={chosen}
      onChoose={(match) => onChoose(found?.find(({ id }) => id === match?.id) ?? null)}
      asked={asked}
      onAsk={setAsked}
      found={found}
    />
  );
}

export function CarField({ orgId, chosen, onChoose, forSale, ...field }: FindProps & {
  orgId: OrgId;
  chosen: Linked<"vehicles">;
  onChoose: (car: Linked<"vehicles">) => void;
  /** Only cars that can still be sold: in stock, or held for a deal that may fall through. */
  forSale?: boolean;
}) {
  const { t } = useLanguage();
  const [asked, setAsked] = useState("");
  const vehicles = useQuery(api.vehicles.selectorOptions, asked ? { orgId, search: asked } : "skip");
  const found = vehicles
    ?.filter(({ status }) => !forSale || status === "AVAILABLE" || status === "RESERVED")
    .map((one) => ({ id: one._id, name: `${one.year} ${one.make} ${one.model}`, detail: one.vin }));
  return (
    <FindField
      label={t("WorkAboutCar")}
      {...field}
      placeholder={t("WorkFindCar")}
      chosen={chosen}
      onChoose={(match) => onChoose(found?.find(({ id }) => id === match?.id) ?? null)}
      asked={asked}
      onAsk={setAsked}
      found={found}
    />
  );
}

/**
 * A new task, or what a task says and who does it. Its time is changed on its own, with a reason, and so is
 * whether it is finished. The task's link to a customer or car this person may not see is left as it is.
 */
export function TaskDialog({ orgId, task: given, me, timeZone, access, onAdd, onEdit, onClose }: Readonly<{
  orgId: OrgId;
  task?: Task;
  me: Id<"users">;
  /** Null only for an edit, which has no day or time in it. */
  timeZone: string | null;
  access: TaskAccess;
  onAdd: (task: NewTask) => Promise<boolean>;
  onEdit: (task: Task, edit: TaskEdit) => Promise<boolean>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  // The task as the dialog opened with it: the page's own copy changes when a colleague saves.
  const [task] = useState(given);
  const [title, setTitle] = useState(task?.title ?? "");
  const [note, setNote] = useState(task?.description ?? "");
  const [who, setWho] = useState<string>(task?.assignedTo ?? me);
  const [urgent, setUrgent] = useState<"yes" | "no">(task?.priority === "HIGH" ? "yes" : "no");
  const [when, setWhen] = useState(() => (timeZone ? nextHour(Date.now(), timeZone) : { date: "", time: "" }));
  const [customer, setCustomer] = useState<Linked<"customers">>(
    task?.customerId && task.customerName ? { id: task.customerId, name: task.customerName } : null,
  );
  const [car, setCar] = useState<Linked<"vehicles">>(
    task?.vehicleId && task.vehicleName ? { id: task.vehicleId, name: task.vehicleName } : null,
  );
  const [missing, setMissing] = useState<readonly string[]>([]);
  const known: Person[] = [{ id: me, name: t("WorkMe") }];
  if (task && task.assignedTo !== me) known.push({ id: task.assignedTo, name: task.assigneeName });

  /** Null when nothing changed: the link then stays as it is, seen by this person or not. */
  function linkChange<T extends string>(before: T | undefined, name: string | null | undefined, now: T | undefined) {
    if ((name ? before : undefined) === now) return undefined;
    return now ?? null;
  }

  async function submit(people: readonly Person[]) {
    const dueDate = task ? task.dueDate : timeZone ? instantOf(when, timeZone) : null;
    const checked = taskSchema.safeParse({
      title: title.trim(),
      assignedTo: people.some(({ id }) => id === who) ? who : "",
      dueDate: dueDate === null ? undefined : new Date(dueDate),
      status: "PENDING",
    });
    setMissing(checked.success ? [] : checked.error.issues.map((issue) => String(issue.path[0])));
    const assignedTo = people.find(({ id }) => id === who)?.id;
    if (!checked.success || dueDate === null || !assignedTo) return false;
    if (!task)
      return onAdd({
        title: title.trim(),
        description: note.trim() || undefined,
        assignedTo,
        dueDate,
        priority: urgent === "yes" ? "HIGH" : undefined,
        customerId: customer?.id,
        vehicleId: car?.id,
      });
    // Only what differs from what the dialog opened with: a colleague may have changed the rest meanwhile.
    const wasUrgent = task.priority === "HIGH" ? "yes" : "no";
    const changed: TaskEdit = {
      title: title === task.title ? undefined : title.trim(),
      description: note === (task.description ?? "") ? undefined : note.trim(),
      assignedTo: assignedTo === task.assignedTo ? undefined : assignedTo,
      // The server cannot clear a priority, so a task that is no longer urgent becomes a normal one.
      priority: urgent === wasUrgent ? undefined : urgent === "yes" ? "HIGH" : "MEDIUM",
      customerId: linkChange(task.customerId, task.customerName, customer?.id),
      vehicleId: linkChange(task.vehicleId, task.vehicleName, car?.id),
    };
    return Object.values(changed).every((value) => value === undefined) || onEdit(task, changed);
  }

  const form = (people: readonly Person[], peopleFailed = false) => (
    <WorkDialog
      title={t(task ? "WorkEditTitle" : "WorkNew")}
      ok={t(task ? "WorkSave" : "WorkAddIt")}
      onSubmit={() => submit(people)}
      onClose={onClose}
    >
      <TextField
        wide
        label={t("WorkWhat")}
        placeholder={t("WorkWhatHint")}
        value={title}
        onChange={setTitle}
        error={missing.includes("title") ? t("WorkNeedWhat") : undefined}
      />
      <SelectField
        label={t("WorkWho")}
        value={who}
        onChange={setWho}
        options={people.map(({ id, name }) => [id, name] as const)}
        error={missing.includes("assignedTo") ? t("WorkNeedWho") : undefined}
      />
      <ChoiceField
        label={t("WorkIsUrgent")}
        value={urgent}
        onChange={setUrgent}
        options={[
          ["no", t("WorkNo")],
          ["yes", t("WorkYes")],
        ]}
      />
      {peopleFailed && <p className="text-[0.9375rem] text-(--show-amber-text) sm:col-span-full">{t("WorkPeopleFailed")}</p>}
      {!task && (
        <WhenFields
          value={when}
          onChange={setWhen}
          error={missing.includes("dueDate") ? whenProblem({ t }, when) : undefined}
        />
      )}
      {access.customers && (
        <OptionalWidgetBoundary widget="task-customer-search" fallback={<FindFailed label={t("WorkAboutCustomer")} />}>
          <CustomerField orgId={orgId} chosen={customer} onChoose={setCustomer} />
        </OptionalWidgetBoundary>
      )}
      {access.vehicles && (
        <OptionalWidgetBoundary widget="task-car-search" fallback={<FindFailed label={t("WorkAboutCar")} />}>
          <CarField orgId={orgId} chosen={car} onChoose={setCar} />
        </OptionalWidgetBoundary>
      )}
      <NoteField optional label={t("WorkNote")} value={note} onChange={setNote} />
    </WorkDialog>
  );
  if (!access.people) return form(known);
  return (
    <OptionalWidgetBoundary widget="task-people" fallback={form(known, true)}>
      <OtherPeople orgId={orgId} known={known}>
        {(people) => form(people)}
      </OtherPeople>
    </OptionalWidgetBoundary>
  );
}
