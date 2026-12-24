"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CustomFieldsSection, useSaveCustomFieldValues } from "@/components/custom-fields/CustomFieldsSection";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { interpolate } from "@/lib/i18n/interpolate";
import { CUSTOMER_FIELDS, customerMistakes, customerValues, type CustomerField } from "./customer.schema";
import { customerRefusal } from "./customerRefusal";
import { isolated, nameOf, type Customer, type CustomerId } from "./customerView";

type OrgId = Id<"organizations">;

const CHECK_PAUSE_MS = 500;

/** Someone on file already has this phone or email. Said while typing; the server refuses it when saving. */
function SameCustomer({ orgId, phone, email: address, except, onOpen }: Readonly<{
  orgId: OrgId;
  phone: string;
  email: string;
  except?: CustomerId;
  onOpen: (id: CustomerId) => void;
}>) {
  const { t } = useLanguage();
  // Opening them closes this window with what was typed in it, so that is asked first.
  const [leavingFor, setLeavingFor] = useState<CustomerId | null>(null);
  const found = useQuery(api.customers.checkDuplicates, {
    orgId,
    phone: phone || undefined,
    email: address || undefined,
    excludeCustomerId: except,
  });
  const same = found?.exactPhoneMatch || found?.exactEmailMatch;
  if (!same) return null;
  const name = nameOf(same) || t("UnknownCustomer");
  const shown = { name: isolated(name) };
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--show-panel) px-4 py-3 sm:col-span-full">
      <p>
        {t("FolkSame")} <bdi className="font-bold">{name}</bdi>
      </p>
      {leavingFor === same._id ? (
        <div className="w-full">
          <p className="font-bold">{t("FolkLeaveNote")}</p>
          <div className="mt-2 flex flex-wrap gap-2.5">
            <button type="button" onClick={() => setLeavingFor(null)} className={outlineButton}>
              {t("FolkKeepWriting")}
            </button>
            <button type="button" onClick={() => onOpen(same._id)} className={outlineButton}>
              {interpolate(t("FolkLeaveOpen"), shown)}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setLeavingFor(same._id)} className={outlineButton}>
          {interpolate(t("FolkOpen"), shown)}
        </button>
      )}
    </div>
  );
}

/** Adding a customer, or changing one. */
export function CustomerDialog({ orgId, customer: given, onOpenCustomer, onClose }: Readonly<{
  orgId: OrgId;
  /** The customer being changed. Without one, a new one is added. */
  customer?: Customer;
  onOpenCustomer: (id: CustomerId) => void;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const create = useMutation(api.customers.create);
  const update = useMutation(api.customers.update);
  const saveOwnFields = useSaveCustomFieldValues({ onlyEdits: true });
  // The customer as the dialog opened with them: the page's own copy changes when a colleague saves.
  const [customer] = useState(given);
  // What this dialog last knew to be saved, so that a second try sends only what is still missing.
  const [before, setBefore] = useState(() => customerValues(given));
  const [values, setValues] = useState(before);
  const [ownFields, setOwnFields] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  // Set once the customer is on the list but their extra fields are not. From then on only those are saved.
  const [added, setAdded] = useState<CustomerId | null>(null);

  const phone = values.phone === before.phone ? "" : values.phone.trim();
  const address = values.email === before.email ? "" : values.email.trim();
  const [asked, setAsked] = useState({ phone: "", email: "" });
  useEffect(() => {
    const timer = setTimeout(() => setAsked({ phone, email: address }), CHECK_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [phone, address]);

  const mistakes = customerMistakes(values, before, !customer);
  const wrong = tried ? mistakes : {};
  const written = (field: CustomerField) => values[field].trim() || undefined;
  // Only what differs from what the dialog opened with: a colleague may have changed the rest meanwhile.
  const changed = (field: CustomerField) => (values[field] === before[field] ? undefined : values[field].trim());

  async function add() {
    let id: CustomerId;
    try {
      id = await create({
        orgId,
        firstName: values.firstName.trim(),
        lastName: values.lastName.trim(),
        phone: written("phone"),
        whatsapp: written("whatsapp"),
        email: written("email"),
        nationalId: written("nationalId"),
        address: written("address"),
      });
    } catch (error) {
      toast.error(customerRefusal(error, t));
      return false;
    }
    try {
      await saveOwnFields(orgId, "customer", id, ownFields);
    } catch (error) {
      // They are on the list, so pressing again must not add them again.
      console.error(error);
      setAdded(id);
      return false;
    }
    toast.success(t("CustomerAddedSuccess"));
    return true;
  }

  async function addFields(id: CustomerId) {
    try {
      await saveOwnFields(orgId, "customer", id, ownFields);
    } catch (error) {
      console.error(error);
      toast.error(t("FolkFieldsNotKept"));
      return false;
    }
    toast.success(t("CustomerAddedSuccess"));
    return true;
  }

  async function change({ _id }: Customer) {
    try {
      if (CUSTOMER_FIELDS.some(([field]) => changed(field) !== undefined))
        await update({
          orgId,
          customerId: _id,
          firstName: changed("firstName"),
          lastName: changed("lastName"),
          phone: changed("phone"),
          whatsapp: changed("whatsapp"),
          email: changed("email"),
          nationalId: changed("nationalId"),
          address: changed("address"),
        });
      setBefore(values);
    } catch (error) {
      toast.error(customerRefusal(error, t));
      return false;
    }
    try {
      await saveOwnFields(orgId, "customer", _id, ownFields);
    } catch (error) {
      console.error(error);
      toast.error(t("FolkFieldsNotKept"));
      return false;
    }
    toast.success(t("CustomerUpdatedSuccess"));
    return true;
  }

  async function submit() {
    if (added) return addFields(added);
    setTried(true);
    if (Object.keys(mistakes).length > 0) return false;
    return customer ? change(customer) : add();
  }

  return (
    <WorkDialog
      title={t(customer ? "EditCustomer" : "AddCustomer")}
      note={added ? undefined : t(customer ? "FolkEditNote" : "FolkAddNote")}
      ok={t(customer || added ? "FolkSave" : "AddCustomer")}
      onSubmit={submit}
      onClose={onClose}
    >
      {added && (
        <p role="alert" className="rounded-xl bg-(--show-panel) px-4 py-3 font-bold sm:col-span-full">
          <bdi>{`${values.firstName} ${values.lastName}`.trim()}</bdi>: {t("FolkFieldsNotSaved")}
        </p>
      )}
      {!added && CUSTOMER_FIELDS.map(([field, label]) => (
        <TextField
          key={field}
          label={t(label)}
          optional={field !== "firstName" && (field !== "lastName" || Boolean(customer))}
          wide={field === "address"}
          value={values[field]}
          onChange={(value) => setValues((held) => ({ ...held, [field]: value }))}
          error={wrong[field] && t(wrong[field])}
        />
      ))}
      {!added && (asked.phone || asked.email) && (
        <OptionalWidgetBoundary widget="customer-same" resetKey={`${asked.phone} ${asked.email}`}>
          <SameCustomer orgId={orgId} phone={asked.phone} email={asked.email} except={customer?._id} onOpen={onOpenCustomer} />
        </OptionalWidgetBoundary>
      )}
      <OptionalWidgetBoundary widget="customer-custom-fields">
        <div className="empty:hidden sm:col-span-full">
          <CustomFieldsSection onlyEdits orgId={orgId} entityType="customer" entityId={customer?._id} onChange={setOwnFields} />
        </div>
      </OptionalWidgetBoundary>
    </WorkDialog>
  );
}
