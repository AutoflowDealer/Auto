import { useState } from "react";
import { useMutation } from "convex/react";
import { nameOf, type Customer } from "@/components/customers/customerView";
import { TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import type { LotSaid } from "@/components/vehicles/list/useLotReads";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getErrorMessage } from "@/lib/errors";
import { parseMajorToMinor } from "@/lib/financeFeeTemplateForm";
import { calculateDBR } from "@/lib/financing";
import type { Guarantor } from "./useCustomerReads";

type FormProps = Readonly<{ orgId: Id<"organizations">; said: LotSaid; customer: Customer; onClose: () => void }>;

/** Thousands in groups of three, on any keyboard: `12,50` is not one, so its comma is never dropped. */
const GROUPED = /^[\d٠-٩۰-۹]{1,3}(?:[,٬][\d٠-٩۰-۹]{3})+(?:[.٫][\d٠-٩۰-۹]*)?$/;
const typedOf = (amount: number | undefined) => (amount ? String(amount) : "");

/**
 * What was typed as an amount, on any keyboard. Empty is zero, as it always was here, and what is no amount is null.
 * One that still reads as it was stored is given back as it was stored, so it never stands in the way of another change.
 */
function amountOf(typed: string, stored: number | undefined): number | null {
  if (typed === typedOf(stored)) return stored ?? 0;
  const trimmed = typed.trim();
  if (trimmed === "") return 0;
  const read = parseMajorToMinor(GROUPED.test(trimmed) ? trimmed.replace(/[,٬]/g, "") : trimmed, 3);
  return read.ok ? read.minor / 1000 : null;
}

/** Where they work, what they earn and what they already pay. */
export function WorkForm({ orgId, said: { t }, customer, onClose }: FormProps) {
  const update = useMutation(api.customers.update);
  const [typed, setTyped] = useState({
    employer: customer.employment?.employer ?? "",
    title: customer.employment?.title ?? "",
    salary: typedOf(customer.employment?.salary),
    debt: typedOf(customer.financials?.totalMonthlyDebt),
  });
  const [tried, setTried] = useState(false);
  const salary = amountOf(typed.salary, customer.employment?.salary);
  const totalMonthlyDebt = amountOf(typed.debt, customer.financials?.totalMonthlyDebt);
  const set = (name: keyof typeof typed) => (value: string) => setTyped((now) => ({ ...now, [name]: value }));
  const wrong = (amount: number | null) => (tried && amount === null ? t("OneFolkNotNumber") : undefined);

  async function submit() {
    setTried(true);
    if (salary === null || totalMonthlyDebt === null) return false;
    try {
      await update({
        customerId: customer._id,
        orgId,
        employment: { employer: typed.employer, title: typed.title, salary },
        financials: { totalMonthlyDebt, dbr: calculateDBR(salary, totalMonthlyDebt, 0) },
      });
    } catch (error) {
      toast.error(getErrorMessage(error));
      return false;
    }
    toast.success(t("FinancialsUpdatedSuccess"));
    return true;
  }

  return (
    <WorkDialog title={t("OneFolkWorkEdit")} about={<bdi className="font-bold">{nameOf(customer)}</bdi>} ok={t("FolkSave")} onSubmit={submit} onClose={onClose}>
      <TextField label={t("OneFolkEmployer")} optional value={typed.employer} onChange={set("employer")} />
      <TextField label={t("OneFolkJob")} optional value={typed.title} onChange={set("title")} />
      <TextField label={t("OneFolkSalary")} optional value={typed.salary} onChange={set("salary")} error={wrong(salary)} />
      <TextField label={t("OneFolkDebt")} optional value={typed.debt} onChange={set("debt")} error={wrong(totalMonthlyDebt)} />
    </WorkDialog>
  );
}

/** Tells whether the guarantor may be acted on now, and says why when not. */
type StillThere = (guarantor: Guarantor) => boolean;

/** A guarantor's details, new or changed. */
export function GuarantorForm({ orgId, said: { t }, customer, guarantor, stillThere, onClose }: FormProps & Readonly<{ guarantor: Guarantor | null; stillThere: StillThere }>) {
  const add = useMutation(api.guarantors.add);
  const update = useMutation(api.guarantors.update);
  const [typed, setTyped] = useState({
    firstName: guarantor?.firstName ?? "",
    lastName: guarantor?.lastName ?? "",
    nationalId: guarantor?.nationalId ?? "",
    phone: guarantor?.phone ?? "",
    relationship: guarantor?.relationship ?? "",
    income: typedOf(guarantor?.income),
  });
  const [tried, setTried] = useState(false);
  const income = amountOf(typed.income, guarantor?.income);
  const { firstName, lastName, nationalId, phone, relationship } = typed;
  const set = (name: keyof typeof typed) => (value: string) => setTyped((now) => ({ ...now, [name]: value }));
  const needed = (value: string) => (tried && !value.trim() ? t("OneFolkNeeded") : undefined);

  async function submit() {
    setTried(true);
    if (income === null || [firstName, lastName, nationalId, phone].some((value) => !value.trim())) return false;
    if (guarantor && !stillThere(guarantor)) return false;
    try {
      if (guarantor) await update({ orgId, guarantorId: guarantor._id, firstName, lastName, nationalId, phone, relationship, income });
      else await add({ orgId, customerId: customer._id, firstName, lastName, nationalId, phone, relationship, income });
    } catch (error) {
      toast.error(getErrorMessage(error));
      return false;
    }
    toast.success(t(guarantor ? "GuarantorUpdatedSuccess" : "GuarantorAddedSuccess"));
    return true;
  }

  return (
    <WorkDialog title={t(guarantor ? "OneFolkGuarantorEdit" : "OneFolkGuarantorAdd")} ok={t("FolkSave")} onSubmit={submit} onClose={onClose}>
      <TextField label={t("FolkFirstName")} value={firstName} onChange={set("firstName")} error={needed(firstName)} />
      <TextField label={t("FolkLastName")} value={lastName} onChange={set("lastName")} error={needed(lastName)} />
      <TextField label={t("FolkNationalId")} value={nationalId} onChange={set("nationalId")} error={needed(nationalId)} />
      <TextField label={t("FolkPhone")} value={phone} onChange={set("phone")} error={needed(phone)} />
      <TextField label={t("OneFolkRelation")} optional value={relationship} onChange={set("relationship")} />
      <TextField label={t("OneFolkSalary")} optional value={typed.income} onChange={set("income")} error={tried && income === null ? t("OneFolkNotNumber") : undefined} />
    </WorkDialog>
  );
}

/** Asks before a guarantor leaves the customer. */
export function DropGuarantor({ orgId, said: { t }, guarantor, stillThere, onClose }: Omit<FormProps, "customer"> & Readonly<{ guarantor: Guarantor; stillThere: StillThere }>) {
  const remove = useMutation(api.guarantors.remove);
  async function submit() {
    if (!stillThere(guarantor)) return false;
    try {
      await remove({ orgId, guarantorId: guarantor._id });
    } catch (error) {
      toast.error(getErrorMessage(error));
      return false;
    }
    toast.success(t("GuarantorRemoved"));
    return true;
  }
  return (
    <WorkDialog
      title={t("OneFolkGuarantorRemove")}
      about={<bdi className="font-bold">{nameOf(guarantor)}</bdi>}
      note={t("OneFolkGuarantorRemoveNote")}
      ok={t("FolkRemove")}
      onSubmit={submit}
      onClose={onClose}
    />
  );
}
