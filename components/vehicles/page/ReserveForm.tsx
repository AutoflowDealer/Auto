import { useId, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { DepositReceiptBankPicker, useDepositReceiptBankOptions } from "@/components/deposits/DepositReceiptBankPicker";
import { outlineButton } from "@/components/page-kit/styles";
import { isChosenMethod } from "@/components/payments/paymentMethod";
import { PaymentMethodSelect, type PaymentMethod } from "@/components/payments/PaymentMethodSelect";
import { SelectField } from "@/components/tasks/TaskFields";
import { toast } from "@/components/ui/sonner";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { getErrorMessage, getLocalizedErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useCarAttempts } from "./CarAttempts";
import type { CarPageProps } from "./carPage";

const CUSTOMERS_SENT = 100;
const field =
  "min-h-11 w-full min-w-0 rounded-xl border border-input bg-(--show-page) px-3.5 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) dark:[color-scheme:dark]";

/** How a deposit would be paid. Kept by the row, so that a failed read of the form does not empty it. */
export type DepositWay = Readonly<{ method?: PaymentMethod; bankId?: Id<"bankAccounts"> }>;

/** Holds the car for a customer, with a deposit or without one. What is typed lives in <CarAttempts>. */
export function ReserveForm({ orgId, access, said, car, way, setWay }: CarPageProps & Readonly<{ way: DepositWay; setWay: (way: DepositWay) => void }>) {
  const { t } = said;
  const id = useId();
  const { reservationKeys, typed } = useCarAttempts();
  const { customerId, deposit, expiresAt } = typed;
  const createReservation = useMutation(api.vehicles.createReservation);
  const customers = useQuery(api.customers.list, { orgId, paginationOpts: { numItems: CUSTOMERS_SENT, cursor: null } });
  const [saving, setSaving] = useState(false);

  const hasDeposit = Number(deposit) > 0;
  const { method, bankId } = way;
  const { code } = useMoneyDisplay();
  const { required: bankRequired, options: banks } = useDepositReceiptBankOptions(orgId, hasDeposit && access.recordDeposit ? method : undefined, code);
  const bankReady = !bankRequired || (banks?.banks.some(({ _id }) => _id === bankId) ?? false);
  const refused = saving || !customerId || (hasDeposit && (!access.recordDeposit || !isChosenMethod(method) || !bankReady));

  async function reserve() {
    if (refused) return;
    setSaving(true);
    const keys = reservationKeys.current;
    // The same key until the server has answered, so that pressing again cannot hold the car twice.
    let idempotencyKey = keys.get(car._id);
    if (!idempotencyKey) {
      idempotencyKey = `vehicle-reservation:${crypto.randomUUID()}`;
      keys.set(car._id, idempotencyKey);
    }
    try {
      await createReservation({
        idempotencyKey,
        orgId,
        vehicleId: car._id,
        customerId: customerId as Id<"customers">,
        depositAmount: hasDeposit ? Number(deposit) : undefined,
        depositMethod: hasDeposit ? method : undefined,
        depositBankAccountId: hasDeposit && bankRequired ? bankId : undefined,
        expiresAt: expiresAt ? new Date(expiresAt).getTime() : undefined,
      });
      keys.delete(car._id);
      typed.clear(car._id);
      setWay({});
      toast.success(t("ReservationCreated"));
    } catch (error) {
      const reused = getErrorMessage(error).includes("Idempotency key reused with different request content");
      toast.error(reused ? t("ReservationAttemptChanged") : getLocalizedErrorMessage(error, t));
    } finally {
      setSaving(false);
    }
  }

  const list = customers?.page ?? [];
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        void reserve();
      }}
    >
      <div className="grid gap-4 @min-[560px]:grid-cols-2 @min-[900px]:grid-cols-3">
        <SelectField
          label={t("SelectCustomer")}
          value={customerId}
          onChange={(next) => typed.type({ customerId: next })}
          options={[
            ["", customers === undefined ? t("Loading") : t("SelectCustomer")],
            ...list.map(({ _id, firstName, lastName }) => [_id, [firstName, lastName].filter(Boolean).join(" ")] as const),
          ]}
        />
        <div className="min-w-0">
          <label htmlFor={`${id}-deposit`} className="mb-1.5 block font-bold">
            {t("DepositAmount")}
          </label>
          <input
            id={`${id}-deposit`}
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={deposit}
            onChange={(event) => typed.type({ deposit: event.target.value })}
            className={field}
          />
        </div>
        <div className="min-w-0">
          <label htmlFor={`${id}-until`} className="mb-1.5 block font-bold">
            {t("ExpiresAt")}
          </label>
          <input
            id={`${id}-until`}
            type="datetime-local"
            value={expiresAt}
            onChange={(event) => typed.type({ expiresAt: event.target.value })}
            className={field}
          />
        </div>
        {hasDeposit && access.recordDeposit && (
          <div className="min-w-0">
            <p className="mb-1.5 font-bold">{t("PaymentMethodLabel")}</p>
            <PaymentMethodSelect
              t={t}
              value={method}
              onValueChange={(next) => setWay({ method: next })}
              ariaLabel={t("PaymentMethodLabel")}
              placeholder={t("DepositChooseMethod")}
            />
          </div>
        )}
        {hasDeposit && access.recordDeposit && bankRequired && (
          <DepositReceiptBankPicker id="reservation-deposit-bank" options={banks} value={bankId} onChange={(next) => setWay({ method, bankId: next })} />
        )}
      </div>
      {customers && !customers.isDone && <p className="text-[0.9375rem] text-muted-foreground">{t("CarCustomersFirst")}</p>}
      {hasDeposit && !access.recordDeposit && (
        <p data-testid="reservation-deposit-needs-manager" className="font-bold text-(--show-amber-text)">
          {t("ReservationDepositNeedsManager")}
        </p>
      )}
      <button type="submit" disabled={refused} className={cn(outlineButton,"disabled:opacity-60")}>
        {t("CreateReservation")}
      </button>
    </form>
  );
}
