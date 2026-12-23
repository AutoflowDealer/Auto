import type { ReactNode } from "react";
import { BillShape } from "@/components/page-kit/CarShape";
import { TodoRow } from "@/components/page-kit/TodoRow";
import { interpolate } from "@/lib/i18n/interpolate";
import { Facts } from "./AttentionRow";
import { showroomLinks } from "./links";
import type { PaymentsData } from "./types";
import { counted, type Wording } from "./wording";

/** One small bill stands for one payment. Past three lines of them the title alone says how many. */
const DRAWN_BILLS = 27;

/** What customers owe by now, the most urgent first. Kinds with nothing in them are left out. */
export function owedPayments({ overdueReceivables, collectionsDueToday, chequesDueThisWeek }: PaymentsData) {
  return [
    { family: "ShowLate", ...overdueReceivables },
    { family: "ShowDueToday", ...collectionsDueToday },
    // Cheques are added up by the server whatever their currency, so their sum is not a figure to show.
    { family: "ShowCheques", count: chequesDueThisWeek.count, amount: null },
  ].filter(({ count }) => count > 0);
}

/**
 * Late customer payments, or what is due next when none are late. The kinds are
 * never added up: a cheque can stand for a payment that is itself due.
 */
export function PaymentsRow({ data, orgId, formatMoney, wording }: {
  data: PaymentsData;
  orgId: string;
  formatMoney: (amount: number, currency: string) => string;
  wording: Wording;
}) {
  const { t } = wording;
  const [urgent, ...others] = owedPayments(data);
  if (!urgent) return null;
  // Past its reading limit the server's counts are floors and its amounts partial sums.
  const words = ({ family, count }: typeof urgent): string => {
    const what = counted(wording, family, count);
    return data.truncated ? interpolate(t("ShowAtLeast"), { what }) : what;
  };
  const facts: ReactNode[] = [
    !data.truncated && urgent.amount !== null && <bdi className="whitespace-nowrap">{formatMoney(urgent.amount, data.currency)}</bdi>,
    // Lines break between facts, not inside them.
    ...others.map((other) => (
      <span key={other.family} className="inline-block">
        {words(other)}
      </span>
    )),
  ];
  return (
    <TodoRow
      title={words(urgent)}
      detail={facts.some(Boolean) && <Facts facts={facts} wording={wording} />}
      picture={
        !data.truncated &&
        urgent.count <= DRAWN_BILLS && (
          <div aria-hidden className="grid max-w-[174px] grid-cols-[repeat(auto-fill,14px)] gap-x-1.5 gap-y-[5px]">
            {Array.from({ length: urgent.count }, (_, index) => (
              <BillShape key={index} tone={urgent.family === "ShowLate" ? "accent" : "amber"} />
            ))}
          </div>
        )
      }
      action={{ href: showroomLinks.receivables(orgId), label: t("ShowViewPayments") }}
    />
  );
}
