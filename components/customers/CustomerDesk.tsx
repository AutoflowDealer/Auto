"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { CustomerBook } from "./CustomerBook";
import { CustomerBoundary } from "./CustomerBoundary";
import { CustomerDialog } from "./CustomerDialog";
import { CustomerImportDialog } from "./CustomerImportDialog";
import { RemoveCustomerDialog } from "./RemoveCustomerDialog";
import type { Access, Customer, CustomerId } from "./customerView";
import { CustomerBones } from "./page/CustomerBones";

type Dialog = { kind: "add" | "import" } | { kind: "edit" | "remove"; customer: Customer };

/** The list and its dialogs. The dialogs sit outside the part that starts again after a failed read, so what is typed stays. */
function Desk({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission } = usePermissions();
  const router = useRouter();
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const access: Access = {
    money: hasPermission(PERMISSIONS.VIEW_FINANCE),
    deals: hasPermission(PERMISSIONS.VIEW_SALES),
    add: hasPermission(PERMISSIONS.CREATE_CUSTOMERS),
    edit: hasPermission(PERMISSIONS.EDIT_CUSTOMERS),
    remove: hasPermission(PERMISSIONS.DELETE_CUSTOMERS),
  };
  const actions = useMemo(
    () => ({
      edit: (customer: Customer) => setDialog({ kind: "edit", customer }),
      remove: (customer: Customer) => setDialog({ kind: "remove", customer }),
    }),
    [],
  );
  const openCustomer = (id: CustomerId) => router.push(`/${orgId}/customers/${id}`);
  // A window closes only itself. A save that finishes late must not close the one opened after it.
  const close = () => setDialog((open) => (open === dialog ? null : open));

  return (
    <>
      <CustomerBoundary>
        <CustomerBook
          orgId={orgId}
          access={access}
          said={{ t, locale }}
          actions={actions}
          onAdd={() => setDialog({ kind: "add" })}
          onImport={() => setDialog({ kind: "import" })}
        />
      </CustomerBoundary>
      {/* Each is shown only while the permission it needs still stands. */}
      {dialog?.kind === "add" && access.add && <CustomerDialog key="add" orgId={orgId} onOpenCustomer={openCustomer} onClose={close} />}
      {dialog?.kind === "edit" && access.edit && (
        <CustomerDialog key={dialog.customer._id} orgId={orgId} customer={dialog.customer} onOpenCustomer={openCustomer} onClose={close} />
      )}
      {dialog?.kind === "remove" && access.remove && <RemoveCustomerDialog orgId={orgId} customer={dialog.customer} onClose={close} />}
      {access.add && <CustomerImportDialog open={dialog?.kind === "import"} onOpenChange={(open) => !open && close()} />}
    </>
  );
}

/** Notifications already sent name a customer this way. The customer has a page of their own now. */
function ToCustomer({ orgId, linked }: Readonly<{ orgId: string; linked: string }>) {
  const router = useRouter();
  useEffect(() => router.replace(`/${orgId}/customers/${encodeURIComponent(linked)}`), [router, orgId, linked]);
  return <CustomerBones />;
}

export function CustomerDesk() {
  const { activeOrgId } = useOrg();
  const linked = useSearchParams().get("highlightId");
  if (!activeOrgId) return null;
  if (linked) return <ToCustomer orgId={activeOrgId} linked={linked} />;
  // Another dealership is another desk: nothing typed, open or read for one shows in the other.
  return <Desk key={activeOrgId} orgId={activeOrgId} />;
}
