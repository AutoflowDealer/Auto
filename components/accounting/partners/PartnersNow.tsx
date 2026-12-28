/** The top of the page: what the partners have in, in one sentence, and how the shares compare. */
import type { ReactNode } from "react";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { MinorAmount } from "../page/MoneyLine";
import type { Said } from "../page/said";
import { headline, shareOf, type Partner, type PartnerPages } from "./partnersView";

/** More partners than this are read faster in the list under the panel. */
const MOST_BARS = 6;

function ShareBars({ rows, said }: Readonly<{ rows: readonly Partner[]; said: Said }>) {
  const bars = rows.flatMap((row) => {
    const amount = shareOf(row);
    return amount && amount.minor > 0 ? [{ row, amount }] : [];
  });
  // A partner below or at zero has no bar, and a picture without that partner would show a part as the whole.
  if (bars.length !== rows.length || bars.length < 2 || bars.length > MOST_BARS) return null;
  const longest = Math.max(...bars.map(({ amount }) => amount.minor));
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-y-3 @min-[640px]:grid-cols-[minmax(0,auto)_minmax(8rem,1fr)_auto] @min-[640px]:gap-x-6">
      {bars.map(({ row, amount }) => (
        <li
          key={row._id}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 [overflow-wrap:anywhere] @min-[640px]:col-span-full @min-[640px]:grid @min-[640px]:grid-cols-subgrid @min-[640px]:gap-x-6"
        >
          <bdi>{row.partnerName || said.t("PartnersUnknown")}</bdi>
          <div aria-hidden className="order-last w-full @min-[640px]:order-none">
            <div className="h-2.5 min-w-1 rounded-[5px] bg-(--show-accent) @min-[640px]:h-3.5" style={{ width: `${(amount.minor / longest) * 100}%` }} />
          </div>
          <span className="ms-auto text-end font-bold">
            <MinorAmount amount={amount} said={said} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export function PartnersNow({ pages, said, children }: Readonly<{
  pages: PartnerPages;
  said: Said;
  /** The first step, when there is no partner yet. */
  children: ReactNode;
}>) {
  const { t } = said;
  const { sentence, values, note, summed } = headline(pages, said);
  return (
    <StatusPanel id="partners-status" sentence={t(sentence)} values={values}>
      <div role="status" className="empty:hidden">
        {pages.state === "loading" && (
          <div aria-hidden className="space-y-4">
            <div className={cn(skeletonBar, "h-4 w-4/5")} />
            <div className={cn(skeletonBar, "h-4 w-3/5")} />
          </div>
        )}
      </div>
      {note && <p className="text-muted-foreground">{t(note)}</p>}
      {summed && pages.state === "ready" && <ShareBars rows={pages.rows} said={said} />}
      <div className="mt-6 flex flex-wrap gap-2.5 empty:hidden">
        {children}
        {pages.state === "failed" && (
          <button type="button" onClick={pages.retry} className={outlineButton}>
            {t("WorkRetry")}
          </button>
        )}
      </div>
    </StatusPanel>
  );
}
