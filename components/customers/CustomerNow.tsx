import Link from "next/link";
import { showroomLinks } from "@/components/dashboard/showroom/links";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { PersonShape } from "@/components/page-kit/CarShape";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { useFacts, type AsOf, type TotalsRead } from "./customerReads";
import { moneyText, owingHeadline, type CustomerId, type Owing } from "./customerView";

/** People drawn at the top. The button beside them lists the rest. */
const DRAWN = 6;

/** In a narrow column a long figure may put its currency on the next line, instead of breaking inside it. */
const loose = (money: string) => money.replace("\u00a0", " ");

type Shared = Readonly<{
  orgId: Id<"organizations">;
  asOf: AsOf | null;
  said: Wording;
  onOpen: (id: CustomerId) => void;
}>;

/** The most late, each with their figure. From a whole read of the totals only. */
function Owers({ top, currency, orgId, asOf, said: { t, locale }, onOpen }: Shared & Readonly<{ top: Owing["top"]; currency: string }>) {
  const drawn = top.slice(0, DRAWN);
  // Someone who was removed can still owe, but their details do not open. The server answers only for who is still here.
  const { facts, reader } = useFacts(orgId, [drawn.map(({ customerId }) => customerId)], asOf);
  const place = "block w-full rounded-lg px-1 py-1 [overflow-wrap:anywhere]";
  return (
    <>
      {reader}
      <ul className="mb-6 grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-x-1 gap-y-4 @min-[640px]:grid-cols-[repeat(auto-fill,7rem)]">
        {drawn.map(({ customerId, name, amount, late }) => {
          const fact = facts.get(customerId);
          const shown = (
            <>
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
            </>
          );
          return (
            <li key={customerId} className="min-w-0 text-center text-sm leading-[1.4]">
              {fact && fact !== "unchecked" ? (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => onOpen(customerId)}
                  className={cn(place, "hover:underline focus-visible:outline-2 focus-visible:outline-(--show-accent-text)")}
                >
                  {shown}
                </button>
              ) : (
                <div className={place}>{shown}</div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Who owes us now, how much of it is late, and the way to follow it up. Only for who may see money. */
export function CustomerNow({ totals, onShowAll, ...shared }: Shared & Readonly<{ totals: TotalsRead; onShowAll: () => void }>) {
  const { orgId, said } = shared;
  const { t } = said;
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
  const { sentence, turn, calm } = owingHeadline(said, customers, { owing, currency });
  const some = owing.complete && owing.customers > 0;
  return (
    <StatusPanel id="customers-now" turn={turn} calm={calm} sentence={sentence}>
      {some && <Owers {...shared} top={owing.top} currency={currency} />}
      {(some || !owing.complete) && (
        <div className="flex flex-wrap gap-2.5">
          <Link prefetch={false} href={showroomLinks.receivables(orgId)} className={mainButton}>
            {t("FolkFollow")}
          </Link>
          {some && owing.customers > DRAWN && (
            <button type="button" onClick={onShowAll} className={outlineButton}>
              {/* The server names only so many. */}
              {owing.top.length < owing.customers
                ? interpolate(t("FolkSomeOwing"), { n: owing.top.length, total: owing.customers })
                : t("FolkAllOwing")}
            </button>
          )}
        </div>
      )}
    </StatusPanel>
  );
}
