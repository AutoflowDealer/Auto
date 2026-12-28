/**
 * Changing a supplier's details (SCRUM-887 slice A).
 *
 * Edits use optimistic concurrency: the form remembers the edit revision it was loaded at and sends
 * that as `expectedVersion`, not the live one. Every successful update raises the revision, contact
 * fields included, so another user's change to ANY field is reported (SUPPLIER_VERSION_CONFLICT)
 * instead of silently overwritten (RFC 9110 section 13: a validator must change when the
 * representation does). The snapshot `version` that money records copy is a different number and
 * is not used here. Only the fields that changed are sent. A name change needs a reason. The
 * answers to a similar-name or shared-legal-identity prompt are kept for as long as the name and
 * identity fields stay as they were, so the two prompts cannot alternate forever.
 */
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import {
  describeSupplierError,
  duplicateCandidates,
  legalIdentityConflict,
  mergeConfirmations,
  refusalCode,
  VERSION_CONFLICT_CODE,
  type ConfirmationMemory,
  type SupplierCandidate,
  type SupplierCreateOptions,
} from "../useSupplierCreateFlow";
import { SupplierAliasesSection } from "./SupplierAliasesSection";
import { SupplierDialogFrame } from "./SupplierDialogFrame";
import { closeSupplierEditorBeforeNavigation, SupplierDiscardDialog, useSupplierNavigationGuard } from "./SupplierDiscardDialog";
import type { FullSupplier } from "./SupplierProfileSummary";
import { DuplicateCandidatesPanel, LegalIdentityPanel, SupplierField, SupplierFields, useTranslate, type SupplierFormValues } from "./shared";

/** The button that opens the form, and where the keyboard goes back to. */
export const EDIT_TRIGGER_ID = "supplier-edit-trigger";

type UpdateArgs = {
  displayName?: string;
  legalName?: string | null;
  contact?: { phone?: string; email?: string; address?: string } | null;
  taxId?: string | null;
  taxJurisdiction?: string | null;
  reason?: string;
};

const trimmed = (value: string | undefined): string => (value ?? "").trim();

export function formFromSupplier(supplier: FullSupplier): SupplierFormValues {
  return {
    displayName: supplier.displayName,
    legalName: supplier.legalName ?? "",
    phone: supplier.contact?.phone ?? "",
    email: supplier.contact?.email ?? "",
    address: supplier.contact?.address ?? "",
    taxId: supplier.taxId ?? "",
    taxJurisdiction: supplier.taxJurisdiction ?? "",
  };
}

/** Only what differs from the loaded record. null clears a field, undefined leaves it. */
export function buildUpdate(base: FullSupplier, values: SupplierFormValues, reason: string): UpdateArgs {
  const was = formFromSupplier(base);
  return { ...nameChange(was, values, reason), ...legalNameChange(was, values), ...contactChange(was, values), ...taxChange(was, values) };
}

const clearable = (value: string): string | null => (value === "" ? null : value);

function nameChange(was: SupplierFormValues, values: SupplierFormValues, reason: string): UpdateArgs {
  const name = values.displayName.trim();
  return name === was.displayName ? {} : { displayName: name, reason: reason.trim() };
}

function legalNameChange(was: SupplierFormValues, values: SupplierFormValues): UpdateArgs {
  const legal = values.legalName.trim();
  return legal === was.legalName ? {} : { legalName: clearable(legal) };
}

function contactChange(was: SupplierFormValues, values: SupplierFormValues): UpdateArgs {
  const phone = trimmed(values.phone);
  const email = trimmed(values.email);
  const address = trimmed(values.address);
  if (phone === was.phone && email === was.email && address === was.address) return {};
  const any = phone || email || address;
  return {
    contact: any ? { ...(phone ? { phone } : {}), ...(email ? { email } : {}), ...(address ? { address } : {}) } : null,
  };
}

function taxChange(was: SupplierFormValues, values: SupplierFormValues): UpdateArgs {
  const taxId = values.taxId.trim();
  const jurisdiction = values.taxJurisdiction.trim().toUpperCase();
  return {
    ...(taxId === was.taxId ? {} : { taxId: clearable(taxId) }),
    ...(jurisdiction === was.taxJurisdiction.toUpperCase() ? {} : { taxJurisdiction: clearable(jurisdiction) }),
  };
}

/** The new edit baseline is the patch the server accepted, including explicit field clears. */
function supplierAfterUpdate(base: FullSupplier, args: UpdateArgs, result: Pick<FullSupplier, "version" | "revision">): FullSupplier {
  return {
    ...base,
    displayName: args.displayName ?? base.displayName,
    legalName: args.legalName === undefined ? base.legalName : (args.legalName ?? undefined),
    contact: args.contact === undefined ? base.contact : (args.contact ?? undefined),
    taxId: args.taxId === undefined ? base.taxId : (args.taxId ?? undefined),
    taxJurisdiction: args.taxJurisdiction === undefined ? base.taxJurisdiction : (args.taxJurisdiction ?? undefined),
    version: result.version,
    revision: result.revision,
  };
}

export function SupplierEditDialog({
  orgId,
  supplier,
  onClose,
}: Readonly<{ orgId: Id<"organizations">; supplier: FullSupplier; onClose: () => void }>) {
  const translate = useTranslate();
  const update = useMutation(api.suppliers.update);
  const router = useRouter();
  // The record the form was loaded from. The live record may move on; this is what edits are
  // measured against and what expectedVersion refers to.
  const [base, setBase] = useState(supplier);
  const [values, setValues] = useState(() => formFromSupplier(supplier));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [candidates, setCandidates] = useState<SupplierCandidate[] | null>(null);
  const [conflictWith, setConflictWith] = useState<Id<"suppliers"> | null>(null);
  const [versionConflict, setVersionConflict] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [aliasState, setAliasState] = useState({ dirty: false, busy: false });

  const args = buildUpdate(base, values, reason);
  const changed = Object.keys(args).filter((key) => key !== "reason").length > 0;
  const nameChanged = args.displayName !== undefined;
  const dirty = changed || reason !== "" || aliasState.dirty;
  const working = busy || aliasState.busy;
  useSupplierNavigationGuard({ dirty, busy: working });
  function requestClose() {
    if (working) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  // The user's explicit answers for the current name and identity fields (see mergeConfirmations).
  const memory = useRef<ConfirmationMemory | null>(null);

  function clearAnswers() {
    setError(null);
    setCandidates(null);
    setConflictWith(null);
    setVersionConflict(false);
  }

  function reload() {
    setBase(supplier);
    setValues(formFromSupplier(supplier));
    setReason("");
    memory.current = null;
    clearAnswers();
  }

  async function save(answer: SupplierCreateOptions = {}) {
    if (busy || !changed) return;
    setNameError(null);
    setReasonError(null);
    if (values.displayName.trim() === "") {
      setNameError(translate("SuppliersDisplayNameRequired"));
      return;
    }
    if (nameChanged && reason.trim() === "") {
      setReasonError(translate("SuppliersNameReasonRequired"));
      return;
    }
    clearAnswers();
    // Only the name and identity fields decide what the server asked about, so only they end the
    // memory; the reason and the contact fields do not.
    const asked = JSON.stringify({
      displayName: args.displayName,
      legalName: args.legalName,
      taxId: args.taxId,
      taxJurisdiction: args.taxJurisdiction,
    });
    memory.current = mergeConfirmations(memory.current, asked, answer);
    const extra = memory.current.options;
    setBusy(true);
    try {
      const result = await update({ orgId, supplierId: base._id, expectedVersion: base.revision, ...args, ...extra });
      toast.success(translate("SuppliersUpdated"));
      memory.current = null;
      setReason("");
      // The live record reflects the save; measure the next edit against what was just written.
      setBase(supplierAfterUpdate(base, args, result));
      if (aliasState.dirty) setConfirmDiscard(true);
      else onClose();
    } catch (caught) {
      const found = duplicateCandidates(caught);
      const conflict = legalIdentityConflict(caught);
      if (found) setCandidates(found);
      else if (conflict) setConflictWith(conflict.existingSupplierId);
      else if (refusalCode(caught) === VERSION_CONFLICT_CODE) setVersionConflict(true);
      else setError(caught);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <SupplierDialogFrame
        title={translate("SuppliersEdit")}
        busy={working}
        onClose={requestClose}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          document.getElementById(EDIT_TRIGGER_ID)?.focus();
        }}
        onClickCapture={(event) => {
          const anchor = event.target instanceof Element ? event.target.closest("a") : null;
          if (!anchor || (!dirty && !working)) return;
          event.preventDefault();
          if (working) return;
          setPendingHref(anchor.getAttribute("href"));
          setConfirmDiscard(true);
        }}
      >
        <form
          className="space-y-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <SupplierFields
            idPrefix="supplier-edit"
            values={values}
            onChange={(next) => {
              setValues(next);
              clearAnswers();
            }}
            disabled={busy}
            displayNameError={nameError}
          />
          {nameChanged && (
            <SupplierField
              id="supplier-edit-reason"
              label={translate("SuppliersNameReason")}
              hint={translate("SuppliersNameReasonHint")}
              error={reasonError}
              value={reason}
              maxLength={500}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonError(null);
              }}
              disabled={busy}
            />
          )}
          {versionConflict && (
            <div role="alert" className="space-y-2 rounded-[14px] bg-(--show-panel) p-4">
              <p className="font-bold">{translate("SuppliersVersionConflictTitle")}</p>
              <p className="text-muted-foreground">{translate("SuppliersVersionConflictBody")}</p>
              <button type="button" onClick={reload} className={outlineButton}>{translate("SuppliersVersionConflictReload")}</button>
            </div>
          )}
          {candidates && (
            <DuplicateCandidatesPanel
              orgId={orgId}
              candidates={candidates}
              busy={busy}
              onConfirmDistinct={(ids) => void save({ confirmDistinctFrom: ids })}
            />
          )}
          {conflictWith && (
            <LegalIdentityPanel
              orgId={orgId}
              existingSupplierId={conflictWith}
              busy={busy}
              onShare={(existing, why) => void save({ sharedLegalIdentityOf: existing, sharedLegalIdentityReason: why })}
            />
          )}
          {error !== null && <p role="alert" className="font-bold text-(--show-accent-text)">{describeSupplierError(error, translate)}</p>}
          <div className="flex flex-wrap gap-2.5">
            <button type="submit" disabled={working || !changed} className={cn(mainButton, "disabled:opacity-60 max-sm:flex-1")}>
              {translate(busy ? "SuppliersSaving" : "SuppliersEditSubmit")}
            </button>
            <button type="button" disabled={busy} onClick={requestClose} className={outlineButton}>{translate("SuppliersCancel")}</button>
          </div>
        </form>
        <div className="border-t pt-5">
          <SupplierAliasesSection orgId={orgId} supplierId={supplier._id} aliases={supplier.aliases ?? []} canManage onEditStateChange={setAliasState} />
        </div>
      </SupplierDialogFrame>
      <SupplierDiscardDialog
        open={confirmDiscard}
        onKeep={() => {
          setConfirmDiscard(false);
          setPendingHref(null);
        }}
        onDiscard={() => closeSupplierEditorBeforeNavigation(onClose, () => {
          if (pendingHref) router.push(pendingHref);
        })}
      />
    </>
  );
}
