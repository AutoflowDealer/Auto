import type { ReactNode } from "react";
import Link from "next/link";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { supplierHref } from "./shared";
import { dueDayText, minorText, whatWeOwe, type BalanceRow } from "./supplierMoney";
import type { Balances } from "./useSupplierBalances";

const quiet = "text-[0.9375rem] text-muted-foreground";
const amberText = "font-bold text-(--show-amber-text)";

/** Both sides of one account, each in its own line and each currency by itself. */
function Amounts({ said, account, today }: Readonly<{ said: Wording; account: BalanceRow; today: string }>) {
  const { t, locale } = said;
  if (!account.complete) return <p className={amberText}>{t("SupUnsure")}</p>;
  const open = account.currencies.filter((one) => one.payableMinor > 0 || one.receivableMinor > 0);
  if (open.length === 0) return <p className={quiet}>{t("SupNoOpen")}</p>;
  return open.map((one) => {
    const side = whatWeOwe(one, today);
    const text = (minor: number) => minorText(minor, one.currency, locale);
    const disputed = one.disputedPayableMinor + one.disputedReceivableMinor > 0;
    return (
      <div key={one.currency}>
        {side && (
          <p>
            <span className={quiet}>{t("SupOwe")}</span> <bdi className="font-extrabold">{text(side.oweMinor)}</bdi>
          </p>
        )}
        {side && side.lateMinor > 0 && (
          <p className="text-[0.9375rem] font-bold text-(--show-accent-text)">
            {[
              side.daysLate !== null && counted(said, "SupLateDays", side.daysLate),
              side.lateMinor < side.oweMinor && interpolate(t("SupLatePart"), { amount: text(side.lateMinor) }),
            ].filter(Boolean).join(" · ") || t("SupLate")}
          </p>
        )}
        {one.receivableMinor > 0 && (
          <p>
            <span className={quiet}>{t("SupOwed")}</span> <bdi className="font-extrabold">{text(one.receivableMinor)}</bdi>
            {one.overdueReceivableMinor > 0 && <span className={quiet}> · {t("SupTheirsLate")}</span>}
          </p>
        )}
        {one.oldestDueDate && !side?.daysLate && (
          <p className={quiet}>
            {interpolate(t(side?.dueDay ? "SupDue" : "SupOldest"), { date: dueDayText(one.oldestDueDate, today, locale) })}
          </p>
        )}
        {disputed && [one.disputedPayableMinor, one.disputedReceivableMinor].filter((minor) => minor > 0).map((minor, index) => (
          <p key={index} className={amberText}>{interpolate(t("SupInDispute"), { amount: text(minor) })}</p>
        ))}
      </div>
    );
  });
}

/** What is known about this supplier's account, or that nobody looked yet. It is never left to look like nothing. */
export function AccountMark({ said, balances, supplierId }: Readonly<{ said: Wording; balances: Balances; supplierId: string }>) {
  if (balances.state === "withheld" || balances.state === "plan") return null;
  const accounts = balances.state === "open" ? balances.accounts : null;
  const account = accounts?.rows.find((row) => row.supplierId === supplierId);
  if (accounts && account) return <Amounts said={said} account={account} today={accounts.today} />;
  if (balances.state === "waiting" || accounts?.checking) return <span aria-hidden className={cn(skeletonBar, "mt-1.5 block h-5 w-32")} />;
  return <p className={quiet}>{said.t("SupNotChecked")}</p>;
}

/** One supplier. The name opens the page, and the whole row is its target. */
export function SupplierListRow({ said, orgId, supplierId, name, stopped, about, children }: Readonly<{
  said: Wording;
  orgId: string;
  supplierId: string;
  name: string;
  stopped?: boolean;
  about?: ReactNode;
  children: ReactNode;
}>) {
  return (
    <li className="relative flex items-start gap-3 border-b py-4 [overflow-wrap:anywhere]">
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-(--show-panel) font-extrabold @max-[520px]:hidden">
        {[...name][0] ?? "؟"}
      </span>
      <div className="grid min-w-0 flex-1 gap-x-6 gap-y-1.5 @min-[640px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <Link
            prefetch={false}
            href={supplierHref(orgId, supplierId)}
            className="text-[1.0625rem] font-bold after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-(--show-accent-text)"
          >
            <bdi>{name}</bdi>
          </Link>
          {stopped && <p className={amberText}>{said.t("SuppliersStatusInactive")}</p>}
          {about && <div className={quiet}>{about}</div>}
        </div>
        <div className="min-w-0 @min-[640px]:text-end">{children}</div>
      </div>
    </li>
  );
}
