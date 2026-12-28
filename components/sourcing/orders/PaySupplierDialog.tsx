"use client";
import { useMemo, useState } from "react";
import { useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { SupplierPaymentDialog } from "@/components/sourcing/SupplierPaymentDialog";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { Lines } from "./ArrivalDialog";
import { payStop, type Live } from "./lineStop";
import { refusalText } from "./orderRefusals";
import { isFromBefore, type Account } from "./orderRows";
import { minorText, supplierText, type Said } from "./orderWords";
import type { RetryKeys } from "./useRetryKeys";

type Banks = FunctionReturnType<typeof api.sourcingPayables.listPaymentBankOptions>;
type Way = "CASH" | "BANK_TRANSFER";

/** Blank leaves the tax to the server; an account that takes none is sent zero. Null is not an amount. */
function taxOf(typed: string, isAllowed: boolean): number | undefined | null {
  if (!isAllowed) return 0;
  if (!typed) return undefined;
  const amount = Number(typed);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

/**
 * Records a payment to a supplier, always the whole amount left. The amount sent is the one in view: when the
 * server's has moved, the window shows the new one and sends nothing until the button is pressed again.
 */
export function PaySupplierDialog({ orgId, opened, live, said, retries, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** The account as it was when the button was pressed. */
  opened: Account;
  live: Live<Account>;
  said: Said;
  retries: RetryKeys;
  onClose: () => void;
}>) {
  const { t } = said;
  const markPaid = useMutation(api.sourcingPayables.markPaid);
  const [way, setWay] = useState<Way>("CASH");
  const [bankId, setBankId] = useState<Id<"bankAccounts"> | null>(null);
  const [tax, setTax] = useState("");
  const [notes, setNotes] = useState("");
  const [seenMinor, setSeenMinor] = useState(opened.settlementAmountMinor);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const payableId = opened._id;
  const { may } = live;
  const queries = useMemo(
    (): RequestForQueries => (may ? { banks: { query: api.sourcingPayables.listPaymentBankOptions, args: { orgId, payableId } } } : {}),
    [may, orgId, payableId],
  );
  const answer: Banks | Error | undefined = useQueries(queries).banks;
  const banks = answer instanceof Error ? undefined : answer;

  // Our own payment can reach the list before the server's answer does: that is not a colleague's.
  const stop = sending ? null : payStop(live);
  const account = live.line ?? opened;
  const supplier = supplierText(account, said);
  const isTaxAllowed = account.vatReclassAllowed === true;
  const aboutLabel = t(isFromBefore(account) ? "OrdAccount" : "Vehicle");
  // Opened with no readable amount, the window shows the first one that comes. No amount was seen before it.
  if (seenMinor === null && account.settlementAmountMinor !== null) setSeenMinor(account.settlementAmountMinor);

  if (stop)
    return (
      <WorkDialog
        title={t("ConfirmSupplierPayment")}
        about={<Lines lines={[[t("SourceDealer"), supplier], [aboutLabel, account.vehicleDesc]]} />}
        onClose={onClose}
      >
        <p role="status" className="font-bold">{t(stop)}</p>
      </WorkDialog>
    );

  async function pay() {
    const liveMinor = account.settlementAmountMinor;
    if (liveMinor !== seenMinor) {
      setSeenMinor(liveMinor);
      setProblem(interpolate(t("OrdPayMoved"), { amount: minorText(said, liveMinor, account.currency) }));
      return;
    }
    if (seenMinor === null) return;
    const bank = banks?.banks.find(({ _id }) => _id === bankId);
    if (way === "BANK_TRANSFER" && (!bank || banks?.truncated)) {
      setProblem(t("OrdNo_bank"));
      return;
    }
    const taxAmount = taxOf(tax, isTaxAllowed);
    if (taxAmount === null) {
      setProblem(t("InvalidVatAmount"));
      return;
    }
    setProblem(null);
    setSending(true);
    try {
      await markPaid({
        orgId,
        payableId,
        expectedSettlementAmountMinor: seenMinor,
        paymentNotes: notes.trim() || undefined,
        paymentMethod: way,
        bankAccountId: way === "BANK_TRANSFER" ? bank?._id : undefined,
        taxAmount,
        idempotencyKey: `mark-paid:${retries.keyFor(payableId)}`,
      });
      retries.forget(payableId);
      toast.success(t("OrdPayDone"));
      onClose();
    } catch (error) {
      setProblem(refusalText(error, t));
      setSending(false);
    }
  }

  return (
    <SupplierPaymentDialog
      open
      payable={{
        aboutLabel,
        vehicleDesc: account.vehicleDesc,
        sourcedFromName: supplier,
        amountDue: account.amountDue,
        settlementAmountMinor: seenMinor,
        currency: account.currency,
      }}
      isPaying={sending}
      notes={notes}
      paymentMethod={way}
      bankAccountId={bankId}
      bankOptions={banks}
      banksFailed={answer instanceof Error ? t("OrdBankFailed") : null}
      taxAmount={tax}
      vatAllowed={isTaxAllowed}
      problem={problem}
      t={t}
      onOpenChange={(open) => !open && onClose()}
      onNotesChange={setNotes}
      onPaymentMethodChange={(next) => {
        setWay(next);
        setBankId(null);
      }}
      onBankAccountChange={setBankId}
      onTaxAmountChange={setTax}
      onConfirm={pay}
    />
  );
}
