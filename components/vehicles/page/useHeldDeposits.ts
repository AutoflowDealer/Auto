import { useMutation } from "convex/react";
import { isChosenMethod } from "@/components/payments/paymentMethod";
import type { PaymentMethod } from "@/components/payments/PaymentMethodSelect";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getErrorMessage } from "@/lib/errors";
import { useCarAttempts } from "./CarAttempts";
import type { CarDeposits } from "./useCarReads";

type Deposit = CarDeposits[number];
type Resolution = "REFUNDED" | "FORFEITED";
type Choice = Readonly<{ method: PaymentMethod; bankAccountId?: string; generation: number }>;

const choiceName = (deposit: Deposit) => `choice/${deposit._id}`;
const payingName = (deposit: Deposit) => `paying/${deposit._id}`;

/**
 * Giving a deposit back, or keeping it. The account the money leaves by is chosen, never assumed. The choice, the key
 * and that it is being sent are kept for each deposit in <CarAttempts>, so that trying again cannot pay twice.
 */
export function useHeldDeposits(orgId: Id<"organizations">, t: (key: string) => string) {
  const releaseDeposit = useMutation(api.deposits.release);
  const { commandId, pendingPayouts, kept, keep } = useCarAttempts();

  /** A choice made for an earlier part of the deposit does not count for what is left of it. */
  function choiceOf(deposit: Deposit): Choice | undefined {
    const choice = kept[choiceName(deposit)] as Choice | undefined;
    return choice?.generation === (deposit.releaseCount ?? 0) ? choice : undefined;
  }
  const isBusy = (deposit: Deposit) => kept[payingName(deposit)] === true;

  async function send(deposit: Deposit, resolution: Resolution, chosen?: PaymentMethod, chosenBank?: Id<"bankAccounts">) {
    if (isBusy(deposit) || (resolution === "REFUNDED" && !isChosenMethod(chosen))) return;
    const depositId = deposit._id;
    const observedReleaseCount = deposit.releaseCount ?? 0;
    const refundMethod = resolution === "REFUNDED" ? chosen : "NONE";
    const bankAccountId = resolution === "REFUNDED" && refundMethod !== "CASH" ? chosenBank : undefined;
    const gate = pendingPayouts.check(String(depositId), resolution, String(refundMethod), bankAccountId);
    if (gate.status === "blocked") return;
    const intent = gate.recordedIntent ?? `release-deposit:${String(depositId)}:${resolution}:${refundMethod}:${bankAccountId ?? "none"}:gen${observedReleaseCount}`;
    pendingPayouts.record(String(depositId), { resolution, method: String(refundMethod), bankAccountId, intent });
    keep(payingName(deposit), true);
    try {
      await releaseDeposit({
        orgId,
        depositId,
        resolution,
        refundMethod: resolution === "REFUNDED" ? chosen : undefined,
        bankAccountId,
        idempotencyKey: commandId.for(intent),
      });
      commandId.retire(intent);
      pendingPayouts.confirm(String(depositId));
      toast.success(t(resolution === "REFUNDED" ? "DepositRefundedSuccess" : "DepositForfeitedSuccess"));
    } catch (error) {
      pendingPayouts.settleFailure(String(depositId), error, intent);
      toast.error(getErrorMessage(error));
    } finally {
      keep(payingName(deposit), false);
    }
  }

  return {
    isBusy,
    choiceOf,
    setMethod: (deposit: Deposit, method: PaymentMethod) => keep(choiceName(deposit), { method, generation: deposit.releaseCount ?? 0 }),
    setBank(deposit: Deposit, bankAccountId: string) {
      const choice = choiceOf(deposit);
      if (choice) keep(choiceName(deposit), { ...choice, bankAccountId });
    },
    refund: (deposit: Deposit, method: PaymentMethod, bank?: Id<"bankAccounts">) => send(deposit, "REFUNDED", method, bank),
    forfeit: (deposit: Deposit) => send(deposit, "FORFEITED"),
    /** An earlier attempt whose outcome nobody knows. It has to be sent again as it was, or let go, before another. */
    unconfirmedOf: (deposit: Deposit) => pendingPayouts.blocked[String(deposit._id)],
    retry(deposit: Deposit) {
      const recorded = pendingPayouts.blocked[String(deposit._id)];
      if (!recorded) return;
      const method = recorded.resolution === "REFUNDED" ? (recorded.method as PaymentMethod) : undefined;
      void send(deposit, recorded.resolution, method, recorded.bankAccountId as Id<"bankAccounts"> | undefined);
    },
    dismiss: (deposit: Deposit) => pendingPayouts.dismiss(String(deposit._id)),
  };
}
export type HeldDeposits = ReturnType<typeof useHeldDeposits>;
