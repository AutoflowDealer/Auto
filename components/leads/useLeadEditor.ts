import { useMutation } from "convex/react";
import type { FunctionArgs } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LEAD_STAGES } from "@/convex/constants";
import { useSaveCustomFieldValues } from "@/components/custom-fields/CustomFieldsSection";
import { counted } from "@/components/dashboard/showroom/wording";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage, getErrorMessage } from "@/lib/errors";
import type { LeadStage } from "./LeadStage";
import type { Lead, LostReason } from "./leadView";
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

const before = (stage: LeadStage, other: LeadStage) => LEAD_STAGES.indexOf(stage) < LEAD_STAGES.indexOf(other);

/** Every way a lead is changed. Each says how it went, and returns whether it was saved. */
export function useLeadEditor({ orgId, said }: Pick<LeadPage, "orgId" | "said">) {
  const { t } = said;
  const createCustomer = useMutation(api.customers.create);
  const createLead = useMutation(api.leads.create);
  const updateLead = useMutation(api.leads.update);
  const removeLead = useMutation(api.leads.softDelete);
  const addNote = useMutation(api.leads.addNote);
  const markLost = useMutation(api.leadLifecycle.markLost);
  const bringBack = useMutation(api.leadLifecycle.bringBack);
  const createTask = useMutation(api.tasks.create);
  const saveCustomFields = useSaveCustomFieldValues();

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
  async function saveEach(leads: readonly Lead[], change: (lead: Lead) => Promise<unknown>, done: string): Promise<boolean> {
    if (leads.length === 1) return save(() => change(leads[0]), `${done}_one`);
    const results = await Promise.allSettled(leads.map(change));
    const refused = results.filter((result) => result.status === "rejected");
    if (refused.length === 0) {
      toast.success(counted(said, done, leads.length));
      return true;
    }
    toast.error(`${counted(said, "ProspectSomeRefused", refused.length)} ${refusalText(refused[0].reason, t)}`);
    return false;
  }

  const update = (lead: Lead, changed: Update) => updateLead({ orgId, leadId: lead.id, ...changed });

  /** A task that belongs to this lead, its customer and its car. */
  const taskFor = (lead: Lead, { title, dueDate, assignedTo }: FollowUp) =>
    createTask({ orgId, status: "PENDING", title, dueDate, assignedTo, leadId: lead.id, customerId: lead.customerId, vehicleId: lead.car?.id });

  /** What follows the first write. When only this fails, the first is still saved, and that is what is said. */
  async function andThen(steps: readonly (() => Promise<unknown>)[], done: string, partly: string): Promise<true> {
    try {
      for (const step of steps) await step();
      toast.success(t(done));
    } catch (error) {
      console.error(error);
      toast.warning(t(partly));
    }
    return true;
  }

  return {
    /** `onCustomer` hears of a person who was put on file, so that a second try does not add them twice. */
    async add(lead: NewLead, customFields: Record<string, string>, onCustomer: (id: Id<"customers">) => void): Promise<boolean> {
      return save(async () => {
        const { customer, vehicleId, assignedUserId, source, notes } = lead;
        let customerId: Id<"customers">;
        if (typeof customer === "string") customerId = customer;
        else {
          const { firstName, lastName, phone } = customer;
          customerId = await createCustomer({ orgId, firstName, lastName, phone });
          onCustomer(customerId);
        }
        const leadId = await createLead({ orgId, customerId, vehicleId, assignedUserId, source, stage: "NEW", notes });
        await saveCustomFields(orgId, "lead", leadId, customFields);
      }, "ProspectSaidAdded");
    },
    edit: (lead: Lead, changed: Update, customFields: Record<string, string>) =>
      save(async () => {
        if (Object.values(changed).some((value) => value !== undefined)) await update(lead, changed);
        await saveCustomFields(orgId, "lead", lead.id, customFields);
      }, "ProspectSaidSaved"),
    setCar: (lead: Lead, vehicleId: Id<"vehicles">) => save(() => update(lead, { vehicleId }), "ProspectSaidCar"),
    give: (leads: readonly Lead[], assignedUserId: Id<"users">) =>
      saveEach(leads, (lead) => update(lead, { assignedUserId }), "ProspectSaidGiven"),
    setStage: (leads: readonly Lead[], stage: LeadStage) => saveEach(leads, (lead) => update(lead, { stage }), "ProspectSaidStage"),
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
    async log(lead: Lead, note: string, spoke: boolean, next: FollowUp | null): Promise<boolean> {
      try {
        await addNote({ orgId, leadId: lead.id, note });
      } catch (error) {
        toast.error(refusalText(error, t));
        return false;
      }
      return andThen(
        [
          ...(spoke && lead.stage === "NEW" ? [() => update(lead, { stage: "CONTACTED" })] : []),
          ...(next ? [() => taskFor(lead, next)] : []),
        ],
        next ? "ProspectSaidLoggedNext" : "ProspectSaidLogged",
        "ProspectSaidLoggedPart",
      );
    },
    /** A test drive is a task at its time, and the lead stands at "test drive" unless it is already further. */
    async drive(lead: Lead, task: FollowUp, canEdit: boolean): Promise<boolean> {
      try {
        await taskFor(lead, task);
      } catch (error) {
        toast.error(refusalText(error, t));
        return false;
      }
      const moves = canEdit && before(lead.stage, "TEST_DRIVE");
      return andThen(moves ? [() => update(lead, { stage: "TEST_DRIVE" })] : [], "ProspectSaidDrive", "ProspectSaidDrivePart");
    },
    addTask: (lead: Lead, task: Omit<FunctionArgs<typeof api.tasks.create>, "orgId" | "status">) =>
      save(
        () => createTask({ ...task, orgId, status: "PENDING", leadId: lead.id, customerId: lead.customerId, vehicleId: lead.car?.id }),
        "WorkSaidAdded",
      ),
  };
}

export type LeadEditor = ReturnType<typeof useLeadEditor>;
