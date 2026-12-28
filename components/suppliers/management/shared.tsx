"use client";

/**
 * Pieces shared by the Suppliers screens (SCRUM-887): the field set, the duplicate and
 * legal-identity panels, and the query error boundary.
 *
 * RTL: only logical utilities (ms-, me-, ps-, text-start) are used, and values that are always
 * left-to-right (tax ids, phone numbers, emails) sit in `dir="ltr"` / `<bdi>` so they do not flip
 * inside an Arabic sentence (https://www.w3.org/International/questions/qa-html-dir).
 */
import { Component, useState, type ComponentProps, type ReactNode } from "react";
import Link from "next/link";
import type { Id } from "@/convex/_generated/dataModel";
import { counted } from "@/components/dashboard/showroom/wording";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getCodedErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { SupplierCandidate } from "../useSupplierCreateFlow";

export type Translate = (key: string) => string;

export function useTranslate(): Translate {
  const { t } = useLanguage();
  return t as Translate;
}

export function SupplierLoadError() {
  const translate = useTranslate();
  return <p role="alert" className="py-4 font-bold">{translate("SuppliersLoadError")}</p>;
}

export function supplierHref(orgId: string, supplierId: string): string {
  return `/${orgId}/suppliers/${supplierId}`;
}

export interface SupplierFormValues {
  displayName: string;
  legalName: string;
  phone: string;
  email: string;
  address: string;
  taxId: string;
  taxJurisdiction: string;
}

export const EMPTY_FORM: SupplierFormValues = {
  displayName: "",
  legalName: "",
  phone: "",
  email: "",
  address: "",
  taxId: "",
  taxJurisdiction: "",
};

const blankToUndefined = (value: string): string | undefined => {
  const text = value.trim();
  return text === "" ? undefined : text;
};

/** The create arguments from the form: blank fields are left out, not sent as empty text. */
export function createFieldsFrom(values: SupplierFormValues) {
  const phone = blankToUndefined(values.phone);
  const email = blankToUndefined(values.email);
  const address = blankToUndefined(values.address);
  const contact = phone || email || address ? { phone, email, address } : undefined;
  return {
    displayName: values.displayName.trim(),
    legalName: blankToUndefined(values.legalName),
    contact,
    taxId: blankToUndefined(values.taxId),
    taxJurisdiction: blankToUndefined(values.taxJurisdiction),
  };
}

const control =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-(--show-page) px-3.5 py-2 text-start font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) disabled:opacity-60 aria-invalid:border-(--show-accent-text)";

/** One labelled line of a supplier form. */
export function SupplierField({ id, label, hint, error, wide = false, lines, className, ...input }: Readonly<{
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  wide?: boolean;
  /** For a text of several lines. */
  lines?: number;
}> & Pick<ComponentProps<"input">, "value" | "disabled" | "maxLength" | "required" | "type" | "dir" | "className"> & {
  onChange: (event: { target: { value: string } }) => void;
}) {
  const wired = {
    ...input,
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(" ") || undefined,
    className: cn(control, className),
  };
  const { type, ...shared } = wired;
  return (
    <div className={cn("min-w-0", wide && "sm:col-span-2")}>
      <label htmlFor={id} className="mb-1.5 block font-bold">{label}</label>
      {lines ? <textarea {...shared} rows={lines} /> : <input {...shared} type={type} />}
      {hint && <p id={`${id}-hint`} className="mt-1 text-[0.9375rem] text-muted-foreground">{hint}</p>}
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">{error}</p>}
    </div>
  );
}

export function SupplierFields({
  idPrefix,
  values,
  onChange,
  disabled,
  displayNameError,
}: Readonly<{
  idPrefix: string;
  values: SupplierFormValues;
  onChange: (next: SupplierFormValues) => void;
  disabled?: boolean;
  displayNameError?: string | null;
}>) {
  const translate = useTranslate();
  const wired = (key: keyof SupplierFormValues) => ({
    value: values[key],
    onChange: (event: { target: { value: string } }) => onChange({ ...values, [key]: event.target.value }),
    disabled,
  });
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <SupplierField
        id={`${idPrefix}-name`}
        label={translate("SuppliersFieldDisplayName")}
        {...wired("displayName")}
        maxLength={200}
        required
        error={displayNameError}
        wide
      />
      <SupplierField id={`${idPrefix}-legal`} label={translate("SuppliersFieldLegalName")} {...wired("legalName")} maxLength={200} wide />
      <SupplierField id={`${idPrefix}-phone`} label={translate("SuppliersFieldPhone")} {...wired("phone")} type="tel" dir="ltr" maxLength={50} />
      <SupplierField id={`${idPrefix}-email`} label={translate("SuppliersFieldEmail")} {...wired("email")} type="email" dir="ltr" maxLength={200} />
      <SupplierField id={`${idPrefix}-address`} label={translate("SuppliersFieldAddress")} {...wired("address")} lines={2} maxLength={500} wide />
      <SupplierField id={`${idPrefix}-tax`} label={translate("SuppliersFieldTaxId")} {...wired("taxId")} dir="ltr" maxLength={64} />
      <SupplierField
        id={`${idPrefix}-jur`}
        label={translate("SuppliersFieldTaxJurisdiction")}
        {...wired("taxJurisdiction")}
        dir="ltr"
        className="uppercase"
        maxLength={16}
        hint={translate("SuppliersTaxJurisdictionHint")}
      />
    </div>
  );
}

/**
 * Similar suppliers the server found. Opening one is the safe default; the explicit "different
 * supplier" button resubmits with exactly these ids as `confirmDistinctFrom`.
 */
export function DuplicateCandidatesPanel({
  orgId,
  candidates,
  busy,
  onConfirmDistinct,
}: Readonly<{
  orgId: string;
  candidates: SupplierCandidate[];
  busy: boolean;
  onConfirmDistinct: (ids: Id<"suppliers">[]) => void;
}>) {
  const translate = useTranslate();
  const title = translate("SuppliersDupTitle");
  return (
    <section role="group" aria-label={title} className={cn(panel, "space-y-3 p-4")}>
      <div>
        <p className="font-extrabold">{title}</p>
        <p className="text-muted-foreground">{translate("SuppliersDupHint")}</p>
      </div>
      <ul>
        {candidates.map((candidate) => (
          <li key={candidate.supplierId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t py-3">
            <span className="min-w-0">
              <bdi className="font-bold">{candidate.displayName}</bdi>
              {candidate.status === "INACTIVE" && (
                <span className="ms-2 text-muted-foreground">{translate("SuppliersStatusInactive")}</span>
              )}
              {(candidate.reasons ?? []).map((reason) => (
                <span key={reason} className="block text-[0.9375rem] text-muted-foreground">{duplicateReasonLabel(reason, translate)}</span>
              ))}
            </span>
            <Link href={supplierHref(orgId, candidate.supplierId)} target="_blank" rel="noreferrer" className={outlineButton}>
              {translate("SuppliersDupOpenExisting")}
            </Link>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className={cn(outlineButton, "disabled:opacity-60")}
        disabled={busy}
        onClick={() => onConfirmDistinct(candidates.map((c) => c.supplierId))}
      >
        {translate("SuppliersDupConfirmDistinct")}
      </button>
    </section>
  );
}

/**
 * The tax id and jurisdiction already belong to a supplier. The default is to open that supplier;
 * the shared-legal-identity path (another branch of the same legal entity) needs a reason and is
 * validated again by the server.
 */
export function LegalIdentityPanel({
  orgId,
  existingSupplierId,
  busy,
  onShare,
}: Readonly<{
  orgId: string;
  existingSupplierId: Id<"suppliers">;
  busy: boolean;
  onShare: (existingSupplierId: Id<"suppliers">, reason: string) => void;
}>) {
  const translate = useTranslate();
  const [reason, setReason] = useState("");
  return (
    <section role="group" aria-label={translate("SuppliersLegalTitle")} className={cn(panel, "space-y-3 p-4")}>
      <div>
        <p className="font-extrabold">{translate("SuppliersLegalTitle")}</p>
        <p className="text-muted-foreground">{translate("SuppliersLegalBody")}</p>
      </div>
      <Link href={supplierHref(orgId, existingSupplierId)} target="_blank" rel="noreferrer" className={cn(outlineButton, "w-fit")}>
        {translate("SuppliersLegalOpenExisting")}
      </Link>
      <div className="space-y-3 border-t pt-3">
        <p className="text-muted-foreground">{translate("SuppliersLegalShareIntro")}</p>
        <SupplierField
          id="supplier-share-reason"
          label={translate("SuppliersLegalShareReason")}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          maxLength={500}
        />
        <button
          type="button"
          className={cn(outlineButton, "disabled:opacity-60")}
          disabled={busy || reason.trim() === ""}
          onClick={() => onShare(existingSupplierId, reason.trim())}
        >
          {translate("SuppliersLegalShareSubmit")}
        </button>
      </div>
    </section>
  );
}

/** A failed Convex query throws during render; this keeps it inside the Suppliers screen. */
export class QueryErrorBoundary extends Component<
  { render: (error: unknown) => ReactNode; children: ReactNode },
  { failed: boolean; error: unknown }
> {
  state = { failed: false, error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { failed: true, error };
  }
  render() {
    return this.state.failed ? this.props.render(this.state.error) : this.props.children;
  }
}

/** A reason code this screen has no label for must not surface as a raw dictionary key. */
function duplicateReasonLabel(reason: string, translate: Translate): string {
  const key = `SuppliersDupReason_${reason}`;
  const label = translate(key);
  return label === key ? translate("SuppliersDupReason_UNKNOWN") : label;
}

/** The localized line for a failed read: a coded refusal, else the generic load error. */
export function loadErrorMessage(error: unknown, translate: Translate): string {
  return getCodedErrorMessage(error, translate) ?? translate("SuppliersLoadError");
}

/** How late an amount is, beside its due day. Nothing when it is not late. */
export function SupplierDaysOverdue({ days }: Readonly<{ days: number | null }>) {
  const said = useLanguage();
  if (days === null || days <= 0 || Number.isNaN(days)) return null;
  return <span className="ms-2 font-bold text-(--show-amber-text)">{counted(said, "SupLateDays", days)}</span>;
}

export function SupplierStatementPlanGate() {
  const translate = useTranslate();
  return <p role="note" className="text-muted-foreground">{translate("SuppliersStmtPlanGate")}</p>;
}
