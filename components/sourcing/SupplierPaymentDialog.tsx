"use client";

import { useId } from "react";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { PaymentMethodSelect, type Translate } from "@/components/payments/PaymentMethodSelect";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { Id } from "@/convex/_generated/dataModel";
import { SUPPLIER_SETTLEMENT_PILOT_METHODS, type SupplierSettlementPilotMethod } from "@/convex/utils/supplierSettlementContainment";
import { formatExactMinorAmount, moneyDisplayScale } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";

type SupplierPaymentDetails = {
  /** What `vehicleDesc` is where it is not a car: a balance from before the system has its title there. */
  aboutLabel?: string;
  vehicleDesc: string;
  sourcedFromName: string;
  amountDue: number;
  settlementAmountMinor: number | null;
  currency: string;
};
type BankOptions = { banks: Array<{ _id: Id<"bankAccounts">; name: string; currency: string }>; truncated: boolean };

const fieldName = "mb-1.5 block font-bold";
const control = "min-h-11 rounded-xl text-base font-medium md:text-base";
/** The method list draws its own button, so its size is set from here. */
const tallList = "[&_button]:h-auto [&_button]:min-h-11 [&_button]:rounded-xl [&_button]:text-base";

/** Why no bank account can be chosen, or null when one can. */
function bankTrouble(options: BankOptions | undefined, isArabic: boolean): string | null {
  if (!options) return isArabic ? "جاري تحميل الحسابات المصرفية..." : "Loading bank accounts...";
  if (options.truncated) return isArabic ? "عدد الحسابات المصرفية أكبر من أن يُعرض هنا." : "Too many active bank accounts to list.";
  if (options.banks.length > 0) return null;
  return isArabic ? "لا يوجد حساب مصرفي نشط بهذه العملة." : "No active bank account is available in this currency.";
}

/** The window that records a payment to a supplier: whom, how much, how, and one button. */
export function SupplierPaymentDialog({
  payable,
  open,
  isPaying,
  notes,
  paymentMethod,
  bankAccountId,
  bankOptions,
  banksFailed,
  taxAmount,
  vatAllowed,
  problem,
  t,
  onOpenChange,
  onNotesChange,
  onPaymentMethodChange,
  onBankAccountChange,
  onTaxAmountChange,
  onConfirm,
}: Readonly<{
  payable: SupplierPaymentDetails | null;
  open: boolean;
  isPaying: boolean;
  notes: string;
  paymentMethod: SupplierSettlementPilotMethod;
  bankAccountId: Id<"bankAccounts"> | null;
  bankOptions: BankOptions | undefined;
  /** Said in place of the bank accounts when they could not be read. */
  banksFailed?: string | null;
  taxAmount: string;
  /** The server's verdict for this payable (`vatReclassAllowed`); false hides the VAT field. */
  vatAllowed: boolean;
  /** Why the last press recorded nothing. */
  problem?: string | null;
  t: Translate;
  onOpenChange: (open: boolean) => void;
  onNotesChange: (notes: string) => void;
  onPaymentMethodChange: (method: SupplierSettlementPilotMethod) => void;
  onBankAccountChange: (bankAccountId: Id<"bankAccounts"> | null) => void;
  onTaxAmountChange: (taxAmount: string) => void;
  onConfirm: () => void;
}>) {
  const { locale } = useLanguage();
  const id = useId();
  if (!open || !payable) return null;
  const { settlementAmountMinor, currency } = payable;
  const isArabic = locale === "ar";
  // Cash or bank transfer only: a cheque or card payment has no issued-cheque / settlement lifecycle and the server refuses both.
  const bankMethod = paymentMethod === "BANK_TRANSFER";
  const bankName = isArabic ? "الحساب المصرفي المدفوع منه" : "Bank account paid from";
  const trouble = banksFailed ?? bankTrouble(bankOptions, isArabic);
  const isBankChosen = !trouble && Boolean(bankOptions?.banks.some((bank) => bank._id === bankAccountId));
  const optional = <span className="font-medium text-muted-foreground"> ({t("Optional")})</span>;
  return (
    <WorkDialog
      title={t("ConfirmSupplierPayment")}
      about={
        <dl className="grid gap-1">
          <div className="flex flex-wrap justify-between gap-x-4">
            <dt className="text-muted-foreground">{t("SourceDealer")}</dt>
            <dd className="min-w-0 font-bold"><bdi>{payable.sourcedFromName}</bdi></dd>
          </div>
          <div className="flex flex-wrap justify-between gap-x-4">
            <dt className="text-muted-foreground">{payable.aboutLabel ?? t("Vehicle")}</dt>
            <dd className="min-w-0 font-bold"><bdi>{payable.vehicleDesc}</bdi></dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <dt className="text-muted-foreground">{t("Amount")}</dt>
            <dd className="min-w-0 text-2xl font-extrabold">
              <span data-testid="supplier-payment-amount" dir="ltr">{settlementAmountMinor == null ? "—" : formatExactMinorAmount(settlementAmountMinor, currency)} {currency}</span>
            </dd>
          </div>
        </dl>
      }
      note={t("OrdPayFirst")}
      onClose={() => !isPaying && onOpenChange(false)}
    >
      <fieldset disabled={isPaying} className="grid min-w-0 gap-4">
        {settlementAmountMinor == null && (
          <p role="alert" className="font-bold text-(--show-accent-text)">{t("ServerError_SUPPLIER_AMOUNT_PRECISION")}</p>
        )}
        <div className={cn("min-w-0", tallList)}>
          <p className={fieldName}>{t("PaymentMethodLabel")}</p>
          <PaymentMethodSelect
            t={t}
            ariaLabel={t("PaymentMethodLabel")}
            methods={SUPPLIER_SETTLEMENT_PILOT_METHODS}
            value={paymentMethod}
            onValueChange={onPaymentMethodChange}
          />
        </div>
        {bankMethod && (
          <div className="min-w-0">
            <p className={fieldName}>{bankName}</p>
            {!trouble && (
              <Select value={bankAccountId ?? undefined} onValueChange={(value) => onBankAccountChange(value as Id<"bankAccounts">)}>
                <SelectTrigger aria-label={bankName} className="h-auto min-h-11 rounded-xl text-base">
                  <SelectValue placeholder={isArabic ? "اختر الحساب المصرفي" : "Select a bank account"} />
                </SelectTrigger>
                <SelectContent>
                  {(bankOptions?.banks ?? []).map((bank) => (
                    <SelectItem key={bank._id} value={bank._id} className="min-h-11 text-base">{bank.name} · {bank.currency}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {trouble && <p role="status" className="font-bold text-(--show-amber-text)">{trouble}</p>}
          </div>
        )}
        {vatAllowed ? (
          <div className="min-w-0">
            <label htmlFor={`${id}-vat`} className={fieldName}>{t("VatAmount")}{optional}</label>
            <Input
              id={`${id}-vat`}
              type="number"
              step={10 ** -moneyDisplayScale(currency)}
              min="0"
              max={payable.amountDue}
              placeholder="0"
              value={taxAmount}
              onChange={(event) => onTaxAmountChange(event.target.value)}
              className={cn("h-auto", control)}
            />
          </div>
        ) : (
          <p role="note" className="text-muted-foreground">{t("PayableNoVatReclass")}</p>
        )}
        <div className="min-w-0">
          <label htmlFor={`${id}-notes`} className={fieldName}>{t("PaymentNotes")}{optional}</label>
          <Textarea
            id={`${id}-notes`}
            value={notes}
            onChange={(event) => onNotesChange(event.target.value)}
            placeholder={t("PaymentNotesPlaceholder")}
            rows={2}
            className={cn("field-sizing-content", control)}
          />
        </div>
        {problem && <p role="alert" className="font-bold text-(--show-accent-text)">{problem}</p>}
        <div className="mt-2 flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={onConfirm}
            disabled={isPaying || settlementAmountMinor == null || (bankMethod && !isBankChosen)}
            className={cn(mainButton, "disabled:opacity-60 max-sm:flex-1")}
          >
            {isPaying ? `${t("Processing")}...` : t("ConfirmPayment")}
          </button>
          <button type="button" onClick={() => onOpenChange(false)} className={outlineButton}>{t("Cancel")}</button>
        </div>
      </fieldset>
    </WorkDialog>
  );
}
