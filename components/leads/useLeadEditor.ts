import { useEffect, useRef } from "react";
import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LEAD_STAGES } from "@/convex/constants";
import { useSaveCustomFieldValues, type OwnFieldsDraft } from "@/components/custom-fields/CustomFieldsSection";
import { counted } from "@/components/dashboard/showroom/wording";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage, getErrorMessage } from "@/lib/errors";
import type { LeadStage } from "./LeadStage";
import { isClosed, type Lead, type LostReason } from "./leadView";
import type { LeadPage } from "./useLeadReads";

/** The server's own refusals, which reach the page as English text, and what the page says for each. */
const REFUSALS: readonly (readonly [start: string, key: string])[] = [
  ["This lead already bought", "ProspectNoLostBought"],
  ["This lead already has a sale recorded", "ProspectNoReopenSale"],
  ["The customer of this lead was removed", "ProspectNoCustomer"],
  ["This lead is not lost", "ProspectNoReopenOpen"],
  ["This lead is already on the list", "ProspectNoRestoreHere"],
  ["This lead was removed", "ProspectNoReopenRemoved"],
  ["Lead not found", "ProspectNotHere"],
  ["Salesperson is not a member", "ProspectNoSeller"],
  ["Assigned user is not a member", "ProspectNoSeller"],
  ["A customer with phone", "ProspectNoSamePhone"],
  ["Rate limit exceeded", "ProspectNoTooFast"],
];

export function refusalText(error: unknown, t: (key: string) => string): string {
  const said = getErrorMessage(error);
  const known = REFUSALS.find(([start]) => said.startsWith(start));
  return getCodedErrorMessage(error, t) ?? t(known ? known[1] : "ProspectSaveFailed");
}

type OwnEdits = OwnFieldsDraft["edits"];
type Update = Omit<FunctionArgs<typeof api.leads.update>, "orgId" | "leadId">;
export type NewLead = Readonly<{
  /** Someone on file, or the name and phone of someone who is not. */
  customer: Id<"customers"> | { firstName: string; lastName: string; phone?: string };
  vehicleId?: Id<"vehicles">;
  assignedUserId?: Id<"users">;
  source: string;
  notes?: string;
}>;
export type FollowUp = Readonly<{ title: string; dueDate: number; assignedTo: Id<"users"> }>;
/** What was saved of a record and what was not: the words for it, which parts, and a second try that does only the rest. */
export type Left = Readonly<{ said: string; missing: readonly string[]; retry: () => Promise<boolean> }>;
export const STAGE_LEFT = "ProspectStageNotMoved";
export const TASK_LEFT = "ProspectTaskNotAdded";
type OnLeft = (left: Left) => void;
/** A write that follows the first one. `missing` names it when the words for the whole do not. */
type FollowStep = Readonly<{ run: () => Promise<unknown>; missing?: string }>;

const before = (stage: LeadStage, other: LeadStage) => LEAD_STAGES.indexOf(stage) < LEAD_STAGES.indexOf(other);

/** A lead as the page has it now: null once it is off the list, undefined while that is not known. */
export type CurrentLead = (id: Id<"leads">) => Lead | null | undefined;

/**
 * Every way a lead is changed. Each says how it went, and returns whether it was saved.
 * A dialog holds the lead as it was when it opened, so a stage is decided from `current`.
 */
export function useLeadEditor({ orgId, said }: Pick<LeadPage, "orgId" | "said">, current: CurrentLead) {
  const { t } = said;
  // A save waits for the server, and the list may change meanwhile: read the newest, not the one it began with.
  const latest = useRef(current);
  useEffect(() => {
    latest.current = current;
  });
  const createCustomer = useMutation(api.customers.create);
  const createLead = useMutation(api.leads.create);
  const updateLead = useMutation(api.leads.update);
  const removeLead = useMutation(api.leads.softDelete);
  const addNote = useMutation(api.leads.addNote);
  const markLost = useMutation(api.leadLifecycle.markLost);
  const bringBack = useMutation(api.leadLifecycle.bringBack);
  const createTask = useMutation(api.tasks.create);
  const saveCustomFields = useSaveCustomFieldValues({ onlyEdits: true });

  async function save(change: () => Promise<unknown>, done: string): Promise<boolean> {
    try {
      await change();
    } catch (error) {
      toast.error(refusalText(error, t));
      return false;
    }
    toast.success(t(done));
    return true;
  }

  /** One write for each lead. When some are refused, how many is said and the dialog stays. */
  async function saveEach(
    leads: readonly Lead[],
    change: (lead: Lead) => Promise<unknown>,
    done: string,
    onRefused?: (ids: readonly string[]) => void,
  ): Promise<boolean> {
    if (leads.length === 1) {
      const saved = await save(() => change(leads[0]), `${done}_one`);
      if (!saved) onRefused?.([leads[0].id]);
      return saved;
    }
    const results = await Promise.allSettled(leads.map(change));
    const refused = results.filter((result) => result.status === "rejected");
    if (refused.length === 0) {
      toast.success(counted(said, done, leads.length));
      return true;
    }
    toast.error(`${counted(said, "ProspectSomeRefused", refused.length)} ${refusalText(refused[0].reason, t)}`);
    onRefused?.(leads.filter((_, index) => results[index].status === "rejected").map(({ id }) => id));
    return false;
  }

  const update = (lead: Lead, changed: Update) => updateLead({ orgId, leadId: lead.id, ...changed });

  /** A task that belongs to this lead, its customer and its car. */
  const taskFor = (lead: Lead, { title, dueDate, assignedTo }: FollowUp) =>
    createTask({ orgId, status: "PENDING", title, dueDate, assignedTo, leadId: lead.id, customerId: lead.customerId, vehicleId: lead.car?.id });

  /** The dealership's own fields, which are a second write: when only they fail, that is what is said. */
  async function saveDetails(leadId: Id<"leads">, customFields: OwnEdits, done: string): Promise<boolean> {
    try {
      await saveCustomFields(orgId, "lead", leadId, customFields);
    } catch (error) {
      console.error(error);
      toast.error(t("ProspectDetailsNotSaved"));
      return false;
    }
    toast.success(t(done));
    return true;
  }

  /** Moves the lead on, unless it is already that far, closed, or no longer known here. */
  async function moveOn(lead: Lead, stage: LeadStage) {
    const live = latest.current(lead.id);
    if (live && before(live.stage, stage)) await update(live, { stage });
  }

  /**
   * What follows the first write. Each step is tried whatever became of the others. When some fail, what
   * is missing is said, and `onLeft` is handed a second try that does only those.
   */
  async function andThen(steps: readonly FollowStep[], done: string, saved: string, onLeft: OnLeft): Promise<boolean> {
    const left: FollowStep[] = [];
    for (const step of steps) {
      try {
        await step.run();
      } catch (error) {
        console.error(error);
        left.push(step);
      }
    }
    if (left.length === 0) {
      toast.success(t(done));
      return true;
    }
    const missing = left.flatMap((step) => step.missing ?? []);
    const said = [saved, ...missing].map((key) => t(key)).join(" ");
    toast.warning(said);
    onLeft({ said, missing, retry: () => andThen(left, done, saved, onLeft) });
    return false;
  }

  /** What follows the note of a call. The dialog asks again for this part alone, with a task that was changed. */
  const finishLog = (lead: Lead, moves: boolean, next: FollowUp | null, onLeft: OnLeft) =>
    andThen(
      [
        ...(moves ? [{ run: () => moveOn(lead, "CONTACTED"), missing: STAGE_LEFT }] : []),
        ...(next ? [{ run: () => taskFor(lead, next), missing: TASK_LEFT }] : []),
      ],
      next ? "ProspectSaidLoggedNext" : "ProspectSaidLogged",
      "ProspectSaidLoggedPart",
      onLeft,
    );

  return {
    /**
     * A second try must make only what is still missing: `onCustomer` hears of a person who was put on
     * file, and `onAddedWithout` of a lead that was added without its extra details.
     */
    async add(
      lead: NewLead,
      customFields: OwnEdits,
      { onCustomer, onAddedWithout }: { onCustomer: (id: Id<"customers">) => void; onAddedWithout: (id: Id<"leads">) => void },
    ): Promise<boolean> {
      const { customer, vehicleId, assignedUserId, source, notes } = lead;
      let customerId: Id<"customers">;
      let leadId: Id<"leads">;
      try {
        if (typeof customer === "string") customerId = customer;
        else {
          const { firstName, lastName, phone } = customer;
          customerId = await createCustomer({ orgId, firstName, lastName, phone });
          onCustomer(customerId);
        }
        leadId = await createLead({ orgId, customerId, vehicleId, assignedUserId, source, stage: "NEW", notes });
      } catch (error) {
        toast.error(refusalText(error, t));
        return false;
      }
      const saved = await saveDetails(leadId, customFields, "ProspectSaidAdded");
      if (!saved) onAddedWithout(leadId);
      return saved;
    },
    details: (leadId: Id<"leads">, customFields: OwnEdits) => saveDetails(leadId, customFields, "ProspectSaidSaved"),
    /** `onLead` hears that the lead itself was saved, whatever happens to its extra details. */
    async edit(lead: Lead, changed: Update, customFields: OwnEdits, onLead: () => void): Promise<boolean> {
      try {
        if (Object.values(changed).some((value) => value !== undefined)) await update(lead, changed);
      } catch (error) {
        toast.error(refusalText(error, t));
        return false;
      }
      onLead();
      return saveDetails(lead.id, customFields, "ProspectSaidSaved");
    },
    setCar: (lead: Lead, vehicleId: Id<"vehicles">) => save(() => update(lead, { vehicleId }), "ProspectSaidCar"),
    give: (leads: readonly Lead[], assignedUserId: Id<"users">) =>
      saveEach(leads, (lead) => update(lead, { assignedUserId }), "ProspectSaidGiven"),
    /** Only leads that are still followed up and stand elsewhere are moved. Nothing to move is nothing to say. */
    async setStage(leads: readonly Lead[], stage: LeadStage, onRefused?: (ids: readonly string[]) => void): Promise<boolean> {
      const moving = leads.map((lead) => latest.current(lead.id) ?? lead).filter((lead) => !isClosed(lead) && lead.stage !== stage);
      return moving.length === 0 || saveEach(moving, (lead) => update(lead, { stage }), "ProspectSaidStage", onRefused);
    },
    lose: (leads: readonly Lead[], reason: LostReason) =>
      saveEach(leads, (lead) => markLost({ orgId, leadId: lead.id, reason }), "ProspectSaidLost"),
    note: (lead: Lead, note: string) => save(() => addNote({ orgId, leadId: lead.id, note }), "ProspectSaidNote"),
    remove: (lead: Lead) => save(() => removeLead({ orgId, leadId: lead.id }), "ProspectSaidRemoved"),
    /** Back on the list as it was: someone who did not buy still did not. */
    restore: (leadId: Id<"leads">, stillLost: boolean) =>
      save(() => bringBack({ orgId, leadId, action: "restore" }), stillLost ? "ProspectSaidRestoredLost" : "ProspectSaidRestored"),
    /** Someone who did not buy is followed up again. */
    reopen: (lead: Lead, assignedUserId: Id<"users"> | undefined) =>
      save(() => bringBack({ orgId, leadId: lead.id, action: "reopen", assignedUserId }), "ProspectSaidReopened"),
    /** The note comes first: it is what happened. A new lead we spoke to is no longer new. */
    async log(lead: Lead, note: string, spoke: boolean, next: FollowUp | null, onLeft: OnLeft): Promise<boolean> {
      try {
        await addNote({ orgId, leadId: lead.id, note });
      } catch (error) {
        toast.error(refusalText(error, t));
        return false;
      }
      return finishLog(lead, spoke, next, onLeft);
    },
    finishLog,
    /** A test drive is a task at its time, and the lead stands at "test drive" unless it is already further. */
    async drive(lead: Lead, task: FollowUp, canEdit: boolean, onLeft: OnLeft): Promise<boolean> {
      try {
        await taskFor(lead, task);
      } catch (error) {
        toast.error(refusalText(error, t));
        return false;
      }
      return andThen(canEdit ? [{ run: () => moveOn(lead, "TEST_DRIVE") }] : [], "ProspectSaidDrive", "ProspectSaidDrivePart", onLeft);
    },
    addTask: (lead: Lead, task: Omit<FunctionArgs<typeof api.tasks.create>, "orgId" | "status">) =>
      save(
        () => createTask({ ...task, orgId, status: "PENDING", leadId: lead.id, customerId: lead.customerId, vehicleId: lead.car?.id }),
        "WorkSaidAdded",
      ),
  };
}

export type LeadEditor = ReturnType<typeof useLeadEditor>;
