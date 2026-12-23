"use client";
import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { CustomFieldsSection } from "@/components/custom-fields/CustomFieldsSection";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { LeadCarField, LeadCustomerField, sellersKnown, SourceField, Team, type Person } from "./LeadFields";
import { newLeadSchema } from "./lead.schema";
import { isolated, type Lead } from "./leadView";
import type { LeadEditor } from "./useLeadEditor";
import type { LeadPage } from "./useLeadReads";

type Known = { id: Id<"customers">; name: string } | null;
type Shared = Readonly<{ page: LeadPage; editor: LeadEditor; onClose: () => void }>;

/** This customer is already being followed up. It is said, never refused: people come back. */
function AlreadyOpen({ page: { orgId, said }, customerId, except }: Readonly<{
  page: LeadPage;
  customerId: Id<"customers">;
  except?: Id<"leads">;
}>) {
  const open = useQuery(api.leads.checkExistingOpenLead, { orgId, customerId, excludeLeadId: except });
  if (!open) return null;
  return (
    <p role="status" className="rounded-xl bg-(--show-panel) px-4 py-3 sm:col-span-full">
      {said.t("ProspectAlreadyOpen")}{" "}
      <Link prefetch={false} href={`/${orgId}/leads/${open._id}`} className="inline-flex min-h-6 items-center font-bold underline underline-offset-4">
        {said.t("ProspectOpenThat")}
      </Link>
    </p>
  );
}

/** Someone on file with the number that was typed, so that nobody is added twice. */
function SameNumber({ page: { orgId, said }, phone, onChoose }: Readonly<{ page: LeadPage; phone: string; onChoose: (customer: Known) => void }>) {
  const found = useQuery(api.customers.selectorOptions, { orgId, search: phone });
  const digits = (value = "") => value.replace(/\D/g, "").slice(-9);
  const same = found?.find((one) => digits(one.phone) === digits(phone));
  if (!same) return null;
  const name = `${same.firstName} ${same.lastName}`.trim();
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--show-panel) px-4 py-3 sm:col-span-full">
      <p>{interpolate(said.t("ProspectSameNumber"), { name: isolated(name) })}</p>
      <button type="button" onClick={() => onChoose({ id: same._id, name })} className={outlineButton}>
        {said.t("ProspectUseThem")}
      </button>
    </div>
  );
}

/** At least this many digits before a number is looked up. */
const PHONE_DIGITS = 7;

function SellerField({ said, value, onChange, people, failed }: Pick<LeadPage, "said"> & Readonly<{
  value: string;
  onChange: (value: string) => void;
  people: readonly Person[];
  failed: boolean;
}>) {
  return (
    <>
      <SelectField
        label={said.t("ProspectSeller")}
        value={value}
        onChange={onChange}
        options={[...(value ? [] : [["", said.t("ProspectNobody")] as const]), ...people.map(({ id, name }) => [id, name] as const)]}
      />
      {failed && <p className="text-[0.9375rem] text-(--show-amber-text) sm:col-span-full">{said.t("WorkPeopleFailed")}</p>}
    </>
  );
}

/** The dealership's own fields. The rest of the form saves without them. */
function OwnFields({ orgId, leadId, onChange }: Readonly<{
  orgId: Id<"organizations">;
  leadId?: Id<"leads">;
  onChange: (values: Record<string, string>) => void;
}>) {
  return (
    <OptionalWidgetBoundary widget="lead-custom-fields">
      <div className="empty:hidden sm:col-span-full">
        <CustomFieldsSection onlyEdits orgId={orgId} entityType="lead" entityId={leadId} onChange={onChange} />
      </div>
    </OptionalWidgetBoundary>
  );
}

function AddLead({ page, editor, onClose, known }: Shared & Readonly<{ known: Known }>) {
  const { orgId, access, said } = page;
  const { t } = said;
  const [customer, setCustomer] = useState<Known>(known);
  // Someone who may add customers but not search them can only write a new one.
  const [fresh, setFresh] = useState(!access.customers);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [askedPhone, setAskedPhone] = useState("");
  const [car, setCar] = useState<Lead["car"]>(null);
  const [source, setSource] = useState("");
  const [seller, setSeller] = useState("");
  const [note, setNote] = useState("");
  const [customFields, setCustomFields] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);
  /** The lead, once it is on the list and only its extra details are still to be saved. */
  const [added, setAdded] = useState<Id<"leads"> | null>(null);
  const writing = fresh && !customer;
  const missing = (value: string, key: string) => (tried && !value.trim() ? t(key) : undefined);

  async function submit(people: readonly Person[]) {
    if (added) return editor.details(added, customFields);
    setTried(true);
    const checked = newLeadSchema.safeParse({
      customer: writing
        ? { firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim() || undefined }
        : (customer?.id ?? ""),
      source,
    });
    if (!checked.success) return false;
    const { customer: who } = checked.data;
    return editor.add(
      {
        customer: typeof who === "string" ? customer!.id : who,
        vehicleId: car?.id,
        assignedUserId: people.find(({ id }) => id === seller)?.id,
        source: checked.data.source,
        notes: note.trim() || undefined,
      },
      customFields,
      { onCustomer: (id) => setCustomer({ id, name: `${firstName} ${lastName}`.trim() }), onAddedWithout: setAdded },
    );
  }

  return (
    <Team orgId={orgId} access={access} known={[{ id: access.me, name: t("WorkMe") }]}>
      {(people, failed) => (
        <WorkDialog title={t("ProspectAdd")} ok={t(added ? "ProspectSaveDetails" : "ProspectAddIt")} onSubmit={() => submit(people)} onClose={onClose}>
          {added ? (
            <p role="status" className="rounded-xl bg-(--show-panel) px-4 py-3 sm:col-span-full">
              {t("ProspectAddedNoDetails")}
            </p>
          ) : (
            <>
              {writing ? (
                <>
                  <TextField label={t("ProspectFirstName")} value={firstName} onChange={setFirstName} error={missing(firstName, "ProspectNeedFirst")} />
                  <TextField label={t("ProspectLastName")} value={lastName} onChange={setLastName} error={missing(lastName, "ProspectNeedLast")} />
                  <div onBlur={() => setAskedPhone(phone.trim())} className="min-w-0">
                    <TextField optional label={t("ProspectPhone")} value={phone} onChange={setPhone} />
                  </div>
                  {access.customers && askedPhone.replace(/\D/g, "").length >= PHONE_DIGITS && (
                    <OptionalWidgetBoundary widget="lead-same-number">
                      <SameNumber page={page} phone={askedPhone} onChoose={setCustomer} />
                    </OptionalWidgetBoundary>
                  )}
                </>
              ) : (
                <LeadCustomerField orgId={orgId} chosen={customer} onChoose={setCustomer} error={tried && !customer ? t("ProspectNeedWho") : undefined} />
              )}
              {!customer && access.customers && access.addCustomers && (
                <button type="button" onClick={() => setFresh(!fresh)} className={cn(outlineButton, "sm:col-span-full sm:justify-self-start")}>
                  {t(fresh ? "ProspectOnFile" : "ProspectNotOnFile")}
                </button>
              )}
              {customer && (
                <OptionalWidgetBoundary widget="lead-already-open" resetKey={customer.id}>
                  <AlreadyOpen page={page} customerId={customer.id} />
                </OptionalWidgetBoundary>
              )}
              {access.cars && <LeadCarField orgId={orgId} chosen={car} onChoose={setCar} />}
              <SourceField orgId={orgId} value={source} onChange={setSource} error={missing(source, "ProspectNeedSource")} />
              {access.people && <SellerField said={said} value={seller} onChange={setSeller} people={people} failed={failed} />}
              <NoteField optional label={t("ProspectNote")} value={note} onChange={setNote} />
            </>
          )}
          <OwnFields orgId={orgId} onChange={setCustomFields} />
        </WorkDialog>
      )}
    </Team>
  );
}

/** Opened from a customer's page: the form waits for their name, and works without it when it cannot be read. */
function AddForCustomer({ customerId, ...shared }: Shared & Readonly<{ customerId: Id<"customers"> }>) {
  const { orgId } = shared.page;
  const customer = useQuery(api.customers.get, { orgId, customerId });
  if (customer === undefined) return null;
  return <AddLead {...shared} known={customer && { id: customerId, name: `${customer.firstName} ${customer.lastName}`.trim() }} />;
}

export function AddLeadDialog({ customerId, ...shared }: Shared & Readonly<{ customerId?: Id<"customers"> }>) {
  const { access, said } = shared.page;
  if (!access.create) return null;
  if (!access.customers && !access.addCustomers)
    return <WorkDialog title={said.t("ProspectAdd")} note={said.t("ProspectCannotFind")} onClose={shared.onClose} />;
  const empty = <AddLead {...shared} known={null} />;
  if (!customerId || !access.customers) return empty;
  return (
    <OptionalWidgetBoundary widget="lead-for-customer" fallback={empty}>
      <AddForCustomer {...shared} customerId={customerId} />
    </OptionalWidgetBoundary>
  );
}

/** What is known about them. The car, the stage and why they did not buy each have a dialog of their own. */
export function EditLeadDialog({ lead: given, page, editor, onClose }: Shared & Readonly<{ lead: Lead }>) {
  const { orgId, access, said } = page;
  const { t } = said;
  // The lead as the dialog opened with it: the page's own copy changes when a colleague saves.
  const [lead] = useState(given);
  // What this dialog last knew to be saved, so that a second try sends only what is still missing.
  const [saved, setSaved] = useState({ customerId: lead.customerId, source: lead.source, seller: lead.seller?.id ?? "", note: lead.note });
  const [customer, setCustomer] = useState<Known>({ id: lead.customerId, name: lead.name || t("UnknownCustomer") });
  const [source, setSource] = useState(lead.source);
  const [seller, setSeller] = useState<string>(lead.seller?.id ?? "");
  const [note, setNote] = useState(lead.note);
  const [customFields, setCustomFields] = useState<Record<string, string>>({});
  const [tried, setTried] = useState(false);

  async function submit(people: readonly Person[]) {
    setTried(true);
    if (!customer || !source) return false;
    // Only what differs from what the dialog opened with: a colleague may have changed the rest meanwhile.
    return editor.edit(
      lead,
      {
        customerId: customer.id === saved.customerId ? undefined : customer.id,
        source: source === saved.source ? undefined : source,
        assignedUserId: seller === saved.seller ? undefined : people.find(({ id }) => id === seller)?.id,
        notes: note === saved.note ? undefined : note.trim(),
      },
      customFields,
      () => setSaved({ customerId: customer.id, source, seller, note }),
    );
  }

  return (
    <Team orgId={orgId} access={access} known={sellersKnown(lead)}>
      {(people, failed) => (
        <WorkDialog title={t("ProspectEditTitle")} ok={t("WorkSave")} onSubmit={() => submit(people)} onClose={onClose}>
          {access.customers && (
            <LeadCustomerField orgId={orgId} chosen={customer} onChoose={setCustomer} error={tried && !customer ? t("ProspectNeedWho") : undefined} />
          )}
          <SourceField orgId={orgId} value={source} onChange={setSource} kept={lead.source} error={tried && !source ? t("ProspectNeedSource") : undefined} />
          {access.people && <SellerField said={said} value={seller} onChange={setSeller} people={people} failed={failed} />}
          <NoteField optional label={t("ProspectNote")} value={note} onChange={setNote} />
          <OwnFields orgId={orgId} leadId={lead.id} onChange={setCustomFields} />
        </WorkDialog>
      )}
    </Team>
  );
}
