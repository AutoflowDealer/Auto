import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { counted } from "@/components/dashboard/showroom/wording";
import { isOpeningOriginDeposit, OpeningDepositActionsDisabled, OpeningDepositBadge } from "@/components/deposits/OpeningDepositMarkers";
import { UnconfirmedPayoutNotice } from "@/components/deposits/UnconfirmedPayoutNotice";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { HeldDepositActions } from "@/components/vehicles/HeldDepositActions";
import { isolated, money, stateWord } from "@/components/vehicles/list/lotWords";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { getErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Part } from "./CarBones";
import { customerText, dateText, holdOf, ready, wordFor, type CarPageProps } from "./carPage";
import { Record, RecordList, Records } from "./Records";
import { ReserveForm, type DepositWay } from "./ReserveForm";
import type { CarDeposits, CarHolds } from "./useCarReads";
import { useHeldDeposits, type HeldDeposits } from "./useHeldDeposits";

const CAN_BE_RESERVED = new Set(["AVAILABLE", "SOURCING", "RESERVED"]);
const HOLD_WORDS: Readonly<Record<CarHolds[number]["status"], string>> = {
  ACTIVE: "ReservationStatusActive",
  RELEASED: "ReservationStatusReleased",
  CONVERTED: "ReservationStatusConverted",
  EXPIRED: "ReservationStatusExpired",
};

function Holds({ holds, busy, release, ...props }: CarPageProps & Readonly<{
  holds: CarHolds;
  busy: boolean;
  release: (id: Id<"vehicleReservations">) => void;
}>) {
  const { access, said } = props;
  const { t } = said;
  return (
    <Records title={t("CarHolds")} empty={holds.length === 0 ? t("CarNoHolds") : undefined}>
      <RecordList>
        {holds.map((hold) => (
          <Record
            key={hold._id}
            title={customerText(said, access, hold.customerName)}
            side={t(HOLD_WORDS[hold.status])}
            about={[
              t(hold.origin === "DEPOSIT" ? "HoldOriginDeposit" : "HoldOriginReservation"),
              interpolate(t("CarReservedOn"), { date: dateText(said, hold.reservedAt) }),
              hold.reservedByName && interpolate(t("CarBy"), { who: isolated(hold.reservedByName) }),
              hold.expiresAt !== undefined && interpolate(t("CarReservedUntil"), { date: dateText(said, hold.expiresAt) }),
              Boolean(hold.depositAmount) && interpolate(t("CarDepositOf"), { amount: money(said, hold.depositAmount ?? 0) }),
              hold.releasedAt !== undefined && interpolate(t("CarReleasedOn"), { date: dateText(said, hold.releasedAt) }),
              hold.releasedAt !== undefined && hold.releasedByName && interpolate(t("CarBy"), { who: isolated(hold.releasedByName) }),
            ]}
          >
            {hold.status === "ACTIVE" && hold.origin === "DEPOSIT" && <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("HoldFromDepositHint")}</p>}
            {hold.status === "ACTIVE" && hold.origin !== "DEPOSIT" && access.edit && (
              <button
                type="button"
                disabled={busy}
                onClick={() => release(hold._id as Id<"vehicleReservations">)}
                className={cn(outlineButton, "mt-2 px-4 disabled:opacity-60")}
              >
                {t("ReleaseReservation")}
              </button>
            )}
          </Record>
        ))}
      </RecordList>
    </Records>
  );
}

function Deposits({ orgId, access, said, deposits, held }: CarPageProps & Readonly<{ deposits: CarDeposits; held: HeldDeposits }>) {
  const { t } = said;
  const { code } = useMoneyDisplay();
  if (deposits.length === 0) return null;
  return (
    <Records title={t("CarDeposits")}>
      <RecordList>
        {deposits.map((deposit) => {
          const opening = isOpeningOriginDeposit(deposit);
          const isHeld = deposit.status === "HELD";
          const unconfirmed = held.unconfirmedOf(deposit);
          const choice = held.choiceOf(deposit);
          const busy = held.busyId === deposit._id;
          return (
            <Record
              key={deposit._id}
              title={
                <>
                  {money(said, deposit.amount)} {opening && <OpeningDepositBadge />}
                </>
              }
              side={wordFor(said, "CarDeposit", deposit.status)}
              about={[
                dateText(said, deposit.createdAt ?? deposit._creationTime),
                (deposit.releasedAmountMinor ?? 0) > 0 && t("DepositAlreadyReleased"),
                deposit.notes,
              ]}
            >
              {isHeld && opening && <OpeningDepositActionsDisabled />}
              {isHeld && !opening && access.releaseDeposit && (
                <div className="mt-2 [&_.text-destructive]:text-(--show-accent-text) [&_button]:min-h-11">
                  <HeldDepositActions
                    t={t}
                    orgId={orgId}
                    currency={code}
                    method={choice?.method}
                    bankAccountId={choice?.bankAccountId ?? ""}
                    onMethodChange={(method) => held.setMethod(deposit, method)}
                    onBankChange={(bank) => held.setBank(deposit, bank)}
                    busy={busy}
                    onRefund={(method, bank) => void held.refund(deposit, method, bank)}
                    onForfeit={() => void held.forfeit(deposit)}
                  />
                  {unconfirmed && (
                    <UnconfirmedPayoutNotice t={t} pending={unconfirmed} busy={busy} onRetry={() => held.retry(deposit)} onDismiss={() => held.dismiss(deposit)} />
                  )}
                </div>
              )}
            </Record>
          );
        })}
      </RecordList>
    </Records>
  );
}

/** Holding the car for a customer, letting it go, and the deposits taken on it. */
export function HoldRow({ asked, ...props }: CarPageProps & Readonly<{
  /** Counts how often the panel's button asked for this row: each time it opens and takes the keyboard. */
  asked: number;
}>) {
  const { orgId, access, said, car, parts } = props;
  const { t } = said;
  const held = useHeldDeposits(orgId, t);
  const [way, setWay] = useState<DepositWay>({});
  const [releasing, setReleasing] = useState(false);
  const releaseReservation = useMutation(api.vehicles.releaseReservation);
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (asked > 0) place.current?.querySelector("summary")?.focus();
  }, [asked]);

  async function release(reservationId: Id<"vehicleReservations">) {
    setReleasing(true);
    try {
      await releaseReservation({ orgId, reservationId });
      toast.success(t("ReservationReleased"));
    } catch (error) {
      toast.error(getErrorMessage(error));
    } finally {
      setReleasing(false);
    }
  }

  const holds = ready(parts.holds);
  const deposits = ready(parts.deposits);
  const here = deposits?.filter(({ status }) => status === "HELD").length ?? 0;
  const summary = [
    ...(car.status === "RESERVED" || holdOf(holds) ? [t("CarHeldNow")] : holds ? [t("CarNotHeld")] : []),
    ...(here > 0 ? [counted(said, "CarDepositsHere", here)] : []),
  ].join(said.locale === "ar" ? "، " : ", ");
  const mayReserve = access.edit && access.customers;
  return (
    <div ref={place}>
      <ClosedRow key={asked} startOpen={asked > 0} keepOnceOpened title={t("CarRowHold")} summary={summary}>
        {mayReserve &&
          (CAN_BE_RESERVED.has(car.status) ? (
            <LoadBoundary failed={t("CarPartFailed")}>
              <ReserveForm {...props} way={way} setWay={setWay} />
            </LoadBoundary>
          ) : (
            <p className="text-muted-foreground">{interpolate(t("CarReserveClosed"), { status: stateWord(said, car.status) })}</p>
          ))}
        <Part read={parts.deposits}>{(data) => <Deposits {...props} deposits={data} held={held} />}</Part>
        <Part read={parts.holds}>{(data) => <Holds {...props} holds={data} busy={releasing} release={(id) => void release(id)} />}</Part>
      </ClosedRow>
    </div>
  );
}
