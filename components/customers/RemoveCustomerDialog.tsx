"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { customerRefusal } from "./customerRefusal";
import { nameOf, type Customer } from "./customerView";

/** Asks before a customer leaves the list. The server decides whether they may, and its reason is shown here. */
export function RemoveCustomerDialog({ orgId, customer, onClose }: Readonly<{
  orgId: Id<"organizations">;
  customer: Customer;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const remove = useMutation(api.customers.softDelete);
  const [refusal, setRefusal] = useState<string | null>(null);

  async function submit() {
    setRefusal(null);
    try {
      await remove({ orgId, customerId: customer._id });
    } catch (error) {
      setRefusal(customerRefusal(error, t));
      return false;
    }
    toast.success(t("CustomerRemovedSuccess"));
    return true;
  }

  return (
    <WorkDialog
      title={t("FolkRemoveTitle")}
      about={
        <p>
          <bdi className="font-bold">{nameOf(customer) || t("UnknownCustomer")}</bdi>
          {customer.phone && (
            <bdi dir="ltr" className="block text-muted-foreground">
              {customer.phone}
            </bdi>
          )}
        </p>
      }
      note={t("FolkRemoveNote")}
      ok={t("FolkRemove")}
      onSubmit={submit}
      onClose={onClose}
    >
      {refusal && (
        <div role="alert" className="rounded-xl border border-(--show-accent-text) px-4 py-3 sm:col-span-full">
          <p className="font-bold text-(--show-accent-text)">{t("FolkCannotRemove")}</p>
          <p>{refusal}</p>
        </div>
      )}
    </WorkDialog>
  );
}
