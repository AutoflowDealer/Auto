"use client";

/**
 * Deactivate (reason required) or reactivate a supplier, behind a confirmation dialog. The text
 * states what the server guarantees: an inactive supplier is not offered for new records, and
 * obligations that already exist stay settleable. Nothing is ever deleted.
 */
import { useState } from "react";
import { useMutation } from "convex/react";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { describeSupplierError } from "../useSupplierCreateFlow";
import { SupplierDialogFrame } from "./SupplierDialogFrame";
import { SupplierField, useTranslate } from "./shared";

/** Mounted only while open, so each opening starts with an empty reason and no error. */
export function SupplierStatusDialog(props: Readonly<StatusDialogProps>) {
  return props.open ? <StatusDialogBody {...props} /> : null;
}

interface StatusDialogProps {
  orgId: Id<"organizations">;
  supplierId: Id<"suppliers">;
  mode: "deactivate" | "reactivate";
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function StatusDialogBody({ orgId, supplierId, mode, onOpenChange }: Readonly<StatusDialogProps>) {
  const translate = useTranslate();
  const deactivate = useMutation(api.suppliers.deactivate);
  const reactivate = useMutation(api.suppliers.reactivate);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isDeactivate = mode === "deactivate";

  async function confirm() {
    if (busy) return;
    if (isDeactivate && reason.trim() === "") {
      setReasonError(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (isDeactivate) await deactivate({ orgId, supplierId, reason: reason.trim() });
      else await reactivate({ orgId, supplierId });
      toast.success(translate(isDeactivate ? "SuppliersDeactivated" : "SuppliersReactivated"));
      onOpenChange(false);
    } catch (caught) {
      setError(describeSupplierError(caught, translate));
    } finally {
      setBusy(false);
    }
  }

  const action = isDeactivate ? "SuppliersDeactivateConfirm" : "SuppliersReactivateConfirm";
  return (
    <SupplierDialogFrame
      title={translate(isDeactivate ? "SuppliersDeactivateTitle" : "SuppliersReactivateTitle")}
      note={translate(isDeactivate ? "SuppliersDeactivateBody" : "SuppliersReactivateBody")}
      busy={busy}
      onClose={() => onOpenChange(false)}
    >
      {isDeactivate && (
        <SupplierField
          id="supplier-deactivate-reason"
          label={translate("SuppliersDeactivateReason")}
          error={reasonError ? translate("SuppliersDeactivateReasonRequired") : null}
          lines={3}
          maxLength={500}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value);
            setReasonError(false);
          }}
          disabled={busy}
        />
      )}
      {error && <p role="alert" className="font-bold text-(--show-accent-text)">{error}</p>}
      <div className="flex flex-wrap gap-2.5">
        <button type="button" disabled={busy} onClick={() => void confirm()} className={cn(mainButton, "disabled:opacity-60 max-sm:flex-1")}>
          {translate(busy ? "SuppliersWorking" : action)}
        </button>
        <button type="button" disabled={busy} onClick={() => onOpenChange(false)} className={cn(outlineButton, "disabled:opacity-60")}>
          {translate("SuppliersCancel")}
        </button>
      </div>
    </SupplierDialogFrame>
  );
}
