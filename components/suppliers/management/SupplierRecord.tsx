import { useState } from "react";
import Link from "next/link";
import { useQuery } from "convex/react";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { interpolate } from "@/lib/i18n/interpolate";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { SupplierAliasesSection } from "./SupplierAliasesSection";
import { EDIT_TRIGGER_ID, SupplierEditDialog } from "./SupplierEditDialog";
import { SupplierSummary, type FullSupplier } from "./SupplierProfileSummary";
import { SupplierRelationshipsSection } from "./SupplierRelationshipsSection";
import { SupplierStatementSection } from "./SupplierStatementSection";
import { SupplierStatusDialog } from "./SupplierStatusDialog";
import { supplierHref, SupplierLoadError, useTranslate } from "./shared";

type Scope = Readonly<{ orgId: Id<"organizations">; supplierId: Id<"suppliers"> }>;

function isFullSupplier(record: unknown): record is FullSupplier {
  return (
    typeof record === "object" && record !== null && "version" in record && "revision" in record && "aliases" in record
  );
}

function Contact({ contact }: Pick<FullSupplier, "contact">) {
  const { phone, email } = contact ?? {};
  if (!phone && !email) return null;
  return (
    <span className="flex flex-wrap gap-x-4 [overflow-wrap:anywhere]">
      {phone && <bdi>{phone}</bdi>}
      {email && <bdi>{email}</bdi>}
    </span>
  );
}

function Stopped({ reason, onReactivate }: Readonly<{ reason: string | undefined; onReactivate?: () => void }>) {
  const translate = useTranslate();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-[18px] border p-5 [overflow-wrap:anywhere]">
      <output aria-live="polite" aria-atomic="true" className="block min-w-0">
        <span className="block font-bold text-(--show-amber-text)">{translate("SupStoppedTurn")}</span>
        <span className="block text-lg font-extrabold">{translate("SupStopped")}</span>
        {reason && <span className="block text-muted-foreground">{interpolate(translate("SuppliersDeactivatedReason"), { reason })}</span>}
      </output>
      {onReactivate && <button type="button" onClick={onReactivate} className={outlineButton}>{translate("SuppliersReactivate")}</button>}
    </div>
  );
}

function Details({ orgId, supplier, onStop, readOnly }: Readonly<{
  orgId: Id<"organizations">;
  supplier: FullSupplier;
  onStop?: () => void;
  readOnly: boolean;
}>) {
  const translate = useTranslate();
  return (
    <ClosedRow title={translate("SupDetails")} summary={translate("SupDetailsShort")}>
      <SupplierSummary supplier={supplier} />
      {supplier.sharedLegalIdentityOf && (
        <p>
          {translate("SuppliersSharedOf")}{" "}
          <Link className="font-bold underline underline-offset-4" href={supplierHref(orgId, supplier.sharedLegalIdentityOf)}>
            {translate("SuppliersDupOpenExisting")}
          </Link>
        </p>
      )}
      <SupplierAliasesSection orgId={orgId} supplierId={supplier._id} aliases={supplier.aliases ?? []} canManage={false} />
      {onStop && <button type="button" onClick={onStop} className={cn(outlineButton, "inline-flex")}>{translate("SuppliersDeactivate")}</button>}
      {readOnly && <p role="note" className="text-muted-foreground">{translate("SuppliersReadOnlyNote")}</p>}
    </ClosedRow>
  );
}

/** One supplier: what is needed now, the account, their cars, and their details. */
export function SupplierRecord({ orgId, supplierId }: Scope) {
  const translate = useTranslate();
  const { hasPermission, isLoading } = usePermissions();
  const canManage = !isLoading && hasPermission(PERMISSIONS.MANAGE_FINANCE);
  const record = useQuery(api.suppliers.get, { orgId, supplierId });
  const [statusMode, setStatusMode] = useState<"deactivate" | "reactivate" | null>(null);
  const [editing, setEditing] = useState(false);

  if (record === undefined) {
    return (
      <output className="block space-y-4 py-6 text-muted-foreground">
        {translate("SuppliersLoading")}
        <span aria-hidden className={cn(skeletonBar, "block h-7 w-1/2")} />
        <span aria-hidden className={cn(skeletonBar, "block h-4 w-1/3")} />
      </output>
    );
  }
  if (!isFullSupplier(record)) return <SupplierLoadError />;
  const inactive = record.status === "INACTIVE";
  return (
    <>
      <div className="space-y-7">
        <PageHead
          title={<bdi>{record.displayName}</bdi>}
          note={<Contact contact={record.contact} />}
          action={canManage && (
            <button id={EDIT_TRIGGER_ID} type="button" onClick={() => setEditing(true)} className={outlineButton}>
              {translate("SuppliersEdit")}
            </button>
          )}
        />
        {inactive && <Stopped reason={record.deactivatedReason} onReactivate={canManage ? () => setStatusMode("reactivate") : undefined} />}
        <SupplierStatementSection orgId={orgId} supplierId={supplierId} name={record.displayName}>
          <ClosedRow title={translate("SuppliersRelationshipsTitle")} summary={translate("SupCarsShort")}>
            <SupplierRelationshipsSection orgId={orgId} supplierId={supplierId} />
          </ClosedRow>
          <Details
            orgId={orgId}
            supplier={record}
            onStop={canManage && !inactive ? () => setStatusMode("deactivate") : undefined}
            readOnly={!isLoading && !canManage}
          />
        </SupplierStatementSection>
      </div>
      {canManage && editing && <SupplierEditDialog orgId={orgId} supplier={record} onClose={() => setEditing(false)} />}
      {canManage && statusMode && (
        <SupplierStatusDialog
          orgId={orgId}
          supplierId={supplierId}
          mode={statusMode}
          open
          onOpenChange={(open) => !open && setStatusMode(null)}
        />
      )}
    </>
  );
}
