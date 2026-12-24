import Link from "next/link";
import { showroomLinks } from "@/components/dashboard/showroom/links";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { PersonShape } from "@/components/page-kit/CarShape";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import type { TotalsRead } from "./customerReads";
import { moneyText, owingHeadline, type CustomerId } from "./customerView";

/** People drawn at the top. The button beside them lists the rest. */
const DRAWN = 6;

/** In a narrow column a long figure may put its currency on the next line, instead of breaking inside it. */
const loose = (money: string) => money.replace("\u00a0", " ");

/** Who owes us now, how much of it is late, and the way to follow it up. Only for who may see money. */
export function CustomerNow({ totals, orgId, said, onOpen, onShowAll }: Readonly<{
  totals: TotalsRead;
  orgId: string;
  said: Wording;
  onOpen: (id: CustomerId) => void;
  onShowAll: () => void;
}>) {
  const { t, locale } = said;
  const { value } = totals;
  if (value === "failed")
    return (
      <div role="alert" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
        <p className="text-lg font-bold">{t("FolkMoneyFailed")}</p>
        <button type="button" onClick={totals.retry} className={cn(outlineButton, "mt-4")}>
          {t("WorkRetry")}
        </button>
      </div>
    );
  if (!value?.owing)
    return (
      <div aria-hidden className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <div className={cn(skeletonBar, "h-5 w-1/3")} />
        <div className={cn(skeletonBar, "h-9 w-4/5")} />
        <div className={cn(skeletonBar, "h-11 w-40")} />
      </div>
    );
  const { owing, currency, customers } = value;
  const { sentence, turn, calm, owes } = owingHeadline(said, customers, { owing, currency });
  return (
    <StatusPanel id="customers-now" turn={turn} calm={calm} sentence={sentence}>
      {owes && (
        <>
          <ul className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-x-1 gap-y-4 @min-[640px]:grid-cols-[repeat(auto-fill,7rem)]">
            {owing.top.slice(0, DRAWN).map(({ customerId, name, amount, late }) => (
              <li key={customerId} className="min-w-0 text-center text-sm leading-[1.4]">
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => onOpen(customerId)}
                  className="block w-full rounded-lg px-1 py-1 [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
                >
                  <span className="mx-auto mb-1 block w-[22px]">
                    <PersonShape tone={late > 0 ? "accent" : "idle"} />
                  </span>
                  <bdi className="line-clamp-2 font-bold">{name.trim() || t("UnknownCustomer")}</bdi>
                  <bdi dir="ltr" className="block">{loose(formatMoneyDisplay(amount, currency, locale))}</bdi>
                  <span className={cn("block", late > 0 ? "font-bold text-(--show-accent-text)" : "text-muted-foreground")}>
                    {late <= 0 && t("FolkNoneLate")}
                    {late > 0 &&
                      (late >= amount ? t("FolkAllLate") : interpolate(t("FolkPartLate"), { amount: loose(moneyText(late, currency, locale)) }))}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2.5">
            <Link prefetch={false} href={showroomLinks.receivables(orgId)} className={mainButton}>
              {t("FolkFollow")}
            </Link>
            {owing.customers > DRAWN && (
              <button type="button" onClick={onShowAll} className={outlineButton}>
                {t("FolkAllOwing")}
              </button>
            )}
          </div>
        </>
      )}
    </StatusPanel>
  );
}
