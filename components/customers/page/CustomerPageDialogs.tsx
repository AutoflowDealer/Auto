import { useState, type Dispatch, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { CustomerDialog } from "@/components/customers/CustomerDialog";
import type { Customer } from "@/components/customers/customerView";
import { SelectedOpeningDepositRefund } from "@/components/customers/OpeningDepositRefundDialog";
import { RemoveCustomerDialog, type Going } from "@/components/customers/RemoveCustomerDialog";
import { toast } from "@/components/ui/sonner";
import { ready } from "@/components/vehicles/page/carPage";
import { DropGuarantor, GuarantorForm, WorkForm } from "./CustomerForms";
import type { CustomerPageProps, CustomerWindow, PageAccess } from "./customerPageView";
import type { Guarantor } from "./useCustomerReads";

/** An open window and the customer as they were when it opened: a form must not change under someone's hands. */
export type OpenedWindow = Readonly<{ window: CustomerWindow; customer: Customer }> | null;

/** Whether this person may still have the window open. A permission can be taken away while it is. */
const mayHave = ({ kind }: CustomerWindow, access: PageAccess) => {
  if (kind === "remove") return access.remove;
  return kind === "refund" ? access.refund : access.edit;
};

/** The page's windows. They sit beside the part that is replaced when a read fails, so what is typed stays. */
export function CustomerPageDialogs({ orgId, access, said, parts, opened, setOpened, going }: Omit<CustomerPageProps, "open" | "customer"> &
  Readonly<{
    opened: OpenedWindow;
    setOpened: Dispatch<SetStateAction<OpenedWindow>>;
    /** Tells the page that the customer is being removed, and then whether they were. */
    going: (state: Going) => void;
  }>) {
  const { t } = said;
  const router = useRouter();
  const relations = ready(parts.relations);
  // The last deposits that were read. A refund that is being typed stays open while they are read again.
  const [seen, setSeen] = useState(relations);
  if (relations && relations !== seen) setSeen(relations);
  if (!opened || !mayHave(opened.window, access)) return null;
  const { window, customer } = opened;
  // A save that finishes late closes its own window, not another one opened since.
  const close = () => setOpened((now) => (now === opened ? null : now));

  /** Someone else may have removed the guarantor while the window was open. Then nothing is sent. */
  function stillThere({ _id }: Guarantor): boolean {
    const guarantors = ready(parts.guarantors);
    if (guarantors?.some((guarantor) => guarantor._id === _id)) return true;
    toast.error(t(guarantors ? "OneFolkGuarantorGone" : "OneFolkSendAgain"));
    return false;
  }

  const form = { orgId, said, customer, onClose: close };
  switch (window.kind) {
    case "edit":
      return <CustomerDialog orgId={orgId} customer={customer} onOpenCustomer={(id) => router.push(`/${orgId}/customers/${id}`)} onClose={close} />;
    case "remove":
      return <RemoveCustomerDialog orgId={orgId} customer={customer} onGoing={going} onClose={close} />;
    case "work":
      return <WorkForm {...form} />;
    case "guarantor":
      return <GuarantorForm {...form} guarantor={window.guarantor} stillThere={stillThere} />;
    case "dropGuarantor":
      return <DropGuarantor {...form} guarantor={window.guarantor} stillThere={stillThere} />;
    case "refund":
      return (
        <SelectedOpeningDepositRefund
          orgId={orgId}
          deposit={seen?.deposits.find(({ _id, status }) => _id === window.depositId && status === "HELD")}
          onClose={close}
        />
      );
  }
}
