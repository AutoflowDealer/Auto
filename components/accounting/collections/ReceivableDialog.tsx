"use client";

import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { dateInputToUtcMs as dateInputToMs } from "@/lib/dateInput";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { toast } from "@/components/ui/sonner";
import { collectionActionErrorMessage } from "./collectionActionErrorMessage";
import { collectionLabel } from "./collectionLabels";
import { todayInput } from "./collectionShared";

function useCustomerVehicleOptions({
  enabled = true,
  customerSearch = "",
  vehicleSearch = "",
  selectedCustomerId,
  selectedVehicleId,
}: {
  enabled?: boolean;
  customerSearch?: string;
  vehicleSearch?: string;
  selectedCustomerId?: string;
  selectedVehicleId?: string;
} = {}) {
  const { activeOrgId } = useOrg();
  const customers = useQuery(
    api.customers.selectorOptions,
    activeOrgId && enabled ? { orgId: activeOrgId, search: customerSearch } : "skip"
  );
  const vehicles = useQuery(
    api.vehicles.selectorOptions,
    activeOrgId && enabled ? { orgId: activeOrgId, search: vehicleSearch } : "skip"
  );
  const selectedCustomer = useQuery(
    api.customers.get,
    activeOrgId && enabled && selectedCustomerId
      ? { orgId: activeOrgId, customerId: selectedCustomerId as Id<"customers"> }
      : "skip"
  );
  const selectedVehicle = useQuery(
    api.vehicles.get,
    activeOrgId && enabled && selectedVehicleId && selectedVehicleId !== "none"
      ? { orgId: activeOrgId, vehicleId: selectedVehicleId as Id<"vehicles"> }
      : "skip"
  );

  const customerOptions = useMemo(() => {
    const list = (customers ?? []).map((customer) => ({
      value: customer._id,
      label: `${customer.firstName} ${customer.lastName}`.trim(),
      subLabel: customer.phone || customer.email || undefined,
    }));
    if (selectedCustomer && !list.some((o) => o.value === selectedCustomer._id)) {
      list.unshift({
        value: selectedCustomer._id,
        label: `${selectedCustomer.firstName} ${selectedCustomer.lastName}`.trim(),
        subLabel: selectedCustomer.phone || selectedCustomer.email || undefined,
      });
    }
    return list;
  }, [customers, selectedCustomer]);

  const vehicleOptions = useMemo(() => {
    const list = (vehicles ?? []).map((vehicle) => ({
      value: vehicle._id,
      label: `${vehicle.year} ${vehicle.make} ${vehicle.model}`,
      subLabel: vehicle.vin,
    }));
    if (selectedVehicle && !list.some((o) => o.value === selectedVehicle._id)) {
      list.unshift({
        value: selectedVehicle._id,
        label: `${selectedVehicle.year} ${selectedVehicle.make} ${selectedVehicle.model}`,
        subLabel: selectedVehicle.vin,
      });
    }
    return list;
  }, [vehicles, selectedVehicle]);

  return { customerOptions, vehicleOptions };
}

export function ReceivableDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const createReceivable = useMutation(api.collections.createReceivable);
  const createInstallmentPlan = useMutation(api.collections.createInstallmentPlan);
  // SCRUM-57. Minted ONCE per user intent and preserved across retries, then
  // cleared only on success — the same pattern the payment and cheque-return
  // dialogs in this file already use. A key minted per ATTEMPT would defeat the
  // guard entirely, since a lost response would retry under a new identity.
  const idempotencyKeyRef = useRef<string | null>(null);
  const [customerSearch, setCustomerSearch] = useState("");
  const [vehicleSearch, setVehicleSearch] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const { customerOptions, vehicleOptions } = useCustomerVehicleOptions({
    enabled: open,
    customerSearch,
    vehicleSearch,
    selectedCustomerId: customerId,
    selectedVehicleId: vehicleId,
  });
  const [mode, setMode] = useState<"single" | "plan">("single");
  const [title, setTitle] = useState("");
  const [sourceType, setSourceType] = useState("INTERNAL_INSTALLMENT");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState(todayInput);
  const [installmentCount, setInstallmentCount] = useState("12");
  const [notes, setNotes] = useState("");
  const [creditSystemKey, setCreditSystemKey] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  // These two sourceTypes are unambiguously an unearned customer hold, not
  // revenue — the backend derives the credit account automatically for them.
  // Every other sourceType could be real income, a cost reimbursement, or a
  // liability, so the accountant must pick explicitly (see
  // collections.resolveReceivableCreditKey).
  const creditKeyIsAutoDerived = sourceType === "CUSTOMER_DEPOSIT" || sourceType === "RESERVATION_PAYMENT";

  async function submit() {
    if (!activeOrgId || !customerId) return;
    if (!creditKeyIsAutoDerived && !creditSystemKey) {
      toast.error(t("CollectionCreditAccountRequired" as any) || "Select what this receivable represents before saving.");
      return;
    }
    setSubmitting(true);
    try {
      idempotencyKeyRef.current ??= `receivable-create:${crypto.randomUUID()}`;
      const common = {
        idempotencyKey: idempotencyKeyRef.current,
        orgId: activeOrgId,
        customerId: customerId as Id<"customers">,
        vehicleId: vehicleId ? vehicleId as Id<"vehicles"> : undefined,
        title: title.trim(),
        notes: notes || undefined,
        creditSystemKey: creditKeyIsAutoDerived
          ? undefined
          : (creditSystemKey as "MISCELLANEOUS_INCOME" | "CUSTOMER_DEPOSITS_LIABILITY" | "GENERAL_EXPENSE"),
      };
      if (mode === "single") {
        await createReceivable({
          ...common,
          amount: Number(amount),
          dueDate: dateInputToMs(dueDate),
          sourceType: sourceType as Doc<"receivables">["sourceType"],
        });
      } else {
        await createInstallmentPlan({
          ...common,
          totalAmount: Number(amount),
          installmentCount: Number(installmentCount),
          firstDueDate: dateInputToMs(dueDate),
          sourceType: sourceType as Doc<"receivables">["sourceType"],
        });
      }
      // Only a SUCCESS retires the identity. A failure keeps it so the operator's
      // retry is recognised as the same intent rather than a second debt.
      idempotencyKeyRef.current = null;
      toast.success(t("CollectionToastReceivableSaved" as any));
      onOpenChange(false);
      setTitle("");
      setAmount("");
      setNotes("");
      setCreditSystemKey("");
    } catch (error) {
      toast.error(collectionActionErrorMessage(error, locale, t));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("NewReceivable" as any)}</DialogTitle>
          <DialogDescription>{t("NewReceivableDesc" as any)}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select value={mode} onValueChange={(value) => setMode(value as "single" | "plan")}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="single">{t("SingleReceivable" as any)}</SelectItem>
              <SelectItem value="plan">{t("InstallmentPlan" as any)}</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sourceType} onValueChange={setSourceType}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {["CUSTOMER_DEPOSIT", "RESERVATION_PAYMENT", "INTERNAL_INSTALLMENT", "BANK_FINANCED_BALANCE", "BANK_TRANSFER", "PAYMENT_LINK", "CHEQUE", "OTHER"].map((source) => (
                <SelectItem key={source} value={source}>{collectionLabel(t, source)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <SearchableSelect
            value={customerId}
            onValueChange={setCustomerId}
            options={customerOptions}
            placeholder={t("Customer" as any)}
            searchPlaceholder={t("SearchCustomersPlaceholder" as any)}
            onSearchChange={setCustomerSearch}
            clientSideFilter={false}
          />
          <SearchableSelect
            value={vehicleId}
            onValueChange={(value) => setVehicleId(value === "none" ? "" : value)}
            options={vehicleOptions}
            placeholder={t("Vehicle" as any)}
            noneLabel={t("NoVehicle" as any)}
            searchPlaceholder={t("SearchVehiclesPlaceholder" as any)}
            onSearchChange={setVehicleSearch}
            clientSideFilter={false}
          />
          <Input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={t("Title" as any)} />
          <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={mode === "single" ? t("Amount" as any) : t("TotalAmount" as any)} />
          <Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />
          {mode === "plan" && <Input type="number" min="1" max="120" value={installmentCount} onChange={(event) => setInstallmentCount(event.target.value)} placeholder={t("Installments" as any)} />}
          {!creditKeyIsAutoDerived && (
            <Select value={creditSystemKey} onValueChange={setCreditSystemKey}>
              <SelectTrigger className="sm:col-span-2">
                <SelectValue placeholder={t("CollectionCreditAccountPlaceholder" as any) || "What does this represent? (required)"} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="MISCELLANEOUS_INCOME">{t("CollectionCreditAccount_MISCELLANEOUS_INCOME" as any) || "Other income"}</SelectItem>
                <SelectItem value="CUSTOMER_DEPOSITS_LIABILITY">{t("CollectionCreditAccount_CUSTOMER_DEPOSITS_LIABILITY" as any) || "Customer deposit liability (not yet earned)"}</SelectItem>
                <SelectItem value="GENERAL_EXPENSE">{t("CollectionCreditAccount_GENERAL_EXPENSE" as any) || "Reimbursement (reduces an expense)"}</SelectItem>
              </SelectContent>
            </Select>
          )}
          <Textarea className="sm:col-span-2" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t("NotesLabel" as any)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
          <Button onClick={submit} disabled={submitting || !customerId || !title || !amount || (!creditKeyIsAutoDerived && !creditSystemKey)}>{submitting ? t("Saving" as any) : t("Save" as any)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
