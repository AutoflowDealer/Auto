import { useEffect, useRef } from "react";
import { depositClassificationKey, depositStatusKey, sortDepositsNewestFirst } from "@/components/customers/customerDepositsPresentation";
import { counted } from "@/components/dashboard/showroom/wording";
import { OpeningDepositBadge } from "@/components/deposits/OpeningDepositMarkers";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { money } from "@/components/vehicles/list/lotWords";
import { Part } from "@/components/vehicles/page/CarBones";
import { dateText, ready } from "@/components/vehicles/page/carPage";
import { Record, RecordList, Records } from "@/components/vehicles/page/Records";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { depositMoney, heldOf, type CustomerPageProps, type DepositRow } from "./customerPageView";
import type { CustomerFacts, CustomerRelations } from "./useCustomerReads";

/** The most deposits the server sends at once. Used only to word the notice that there may be more. */
const DEPOSITS_READ = 100;

function Debts({ said, facts: { owed, currency } }: Pick<CustomerPageProps, "said"> & Readonly<{ facts: CustomerFacts }>) {
  const { t } = said;
  if (!owed) return null;
  return (
    <Records title={t("OneFolkDebts")} empty={owed.items.length === 0 ? t("OneFolkNoDebts") : undefined} note={!owed.complete && t("OneFolkDebtsCut")}>
      <RecordList>
        {owed.items.map((debt) => (
          <Record
            key={debt.receivableDocumentId ?? debt.receivableId ?? `${debt.title}/${debt.dueDate}`}
            title={<bdi>{debt.title}</bdi>}
            side={money({ ...said, currency }, debt.outstandingAmount)}
            about={[
              debt.late && t("OneFolkDebtLate"),
              interpolate(t("OneFolkDue"), { day: dateText(said, debt.dueDate) }),
              debt.installmentNumber !== undefined &&
                debt.totalInstallments !== undefined &&
                interpolate(t("OneFolkInstalment"), { n: debt.installmentNumber, total: debt.totalInstallments }),
              debt.vehicle,
            ]}
          />
        ))}
      </RecordList>
    </Records>
  );
}

function Deposit({ access, said, open, deposit }: Pick<CustomerPageProps, "access" | "said" | "open"> & Readonly<{ deposit: DepositRow }>) {
  const { t } = said;
  const opening = deposit.origin === "OPENING";
  const held = deposit.status === "HELD";
  const started = deposit.openingRefundReserved;
  return (
    <Record
      title={
        <>
          {t(depositClassificationKey(deposit))}
          {opening && (
            <>
              {" "}
              <OpeningDepositBadge />
            </>
          )}
        </>
      }
      side={depositMoney(said, deposit)}
      about={[t(started ? "OpeningDepositRefundReserved" : depositStatusKey(deposit.status)), deposit.vehicleDesc, dateText(said, deposit.createdAt)]}
    >
      {held && opening && !started && deposit.openingDepositKind === "RESERVATION" && (
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">
          {t(deposit.vehicleId ? "CustomerOpeningDepositUseLinkedVehicle" : "CustomerOpeningDepositUseAnyVehicle")}
        </p>
      )}
      {held && opening && access.refund && (
        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "refund", depositId: deposit._id })} className={cn(outlineButton, "mt-2 px-4")}>
          {t(started ? "OpeningDepositContinueRefund" : "OpeningDepositReserveRefund")}
        </button>
      )}
    </Record>
  );
}

function Deposits({ relations, ...page }: Pick<CustomerPageProps, "access" | "said" | "open"> & Readonly<{ relations: CustomerRelations }>) {
  const { t } = page.said;
  const deposits = sortDepositsNewestFirst(relations.deposits ?? []);
  return (
    <Records
      title={t("CustomerDeposits")}
      empty={deposits.length === 0 ? t("CustomerDepositsEmpty") : undefined}
      note={relations.depositsTruncated && interpolate(t("CustomerDepositsTruncated"), { count: DEPOSITS_READ })}
    >
      <RecordList>
        {deposits.map((deposit) => (
          <Deposit key={deposit._id} {...page} deposit={deposit} />
        ))}
      </RecordList>
    </Records>
  );
}

/**
 * What they owe, for who may see money, and the deposits, for who may see sales. The server sends an empty list of
 * deposits to anyone else, so for them the page has no word about deposits at all.
 */
export function MoneyRow({ asked, access, said, open, parts }: CustomerPageProps & Readonly<{
  /** Counts how often the panel's button asked for this row: each time it opens and takes the keyboard. */
  asked: number;
}>) {
  const { t } = said;
  const place = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = place.current?.querySelector("details");
    if (asked === 0 || !row) return;
    row.open = true;
    row.querySelector("summary")?.focus();
  }, [asked]);
  if (!access.money && !access.deals) return null;
  const relations = access.deals ? ready(parts.relations) : null;
  const held = relations && !relations.depositsTruncated ? heldOf(relations).length : 0;
  return (
    <div ref={place}>
      <ClosedRow
        title={t(access.deals ? "OneFolkRowMoney" : "OneFolkDebts")}
        summary={held > 0 && counted(said, "OneFolkDeposits", held)}
      >
        {access.money && <Part read={parts.facts}>{(facts) => <Debts said={said} facts={facts} />}</Part>}
        {access.deals && <Part read={parts.relations}>{(read) => <Deposits access={access} said={said} open={open} relations={read} />}</Part>}
      </ClosedRow>
    </div>
  );
}
