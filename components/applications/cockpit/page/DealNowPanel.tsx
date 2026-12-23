import type { ReactNode } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import type { SettlementDenominationDetail } from "../DealWorkflowAction";
import type { MissingItem } from "./dealMissingItems";
import type { NowPanel } from "./buildNowPanel";
import type { T } from "./dealPageText";

const bigButton = cn(mainButton, "min-h-[54px] w-full px-[30px] text-lg @min-[640px]:w-auto");

/**
 * "Recorded settlement: 15,625 USD · Organisation currency: JOD", with each
 * money run isolated LTR so an RTL paragraph cannot reorder "15,625 USD" into
 * "USD 15,625".
 */
function SettlementDenominationLine({ detail }: Readonly<{ detail: SettlementDenominationDetail }>) {
  return (
    <p className="text-sm" data-testid="settlement-denomination-detail">
      {detail.recordedLabel}: <bdi dir="ltr">{detail.recordedAmount}</bdi> · {detail.orgLabel}:{" "}
      <bdi dir="ltr">{detail.orgCurrency}</bdi>
    </p>
  );
}

/** Whose turn it is, one sentence, why, one main button, and what else is missing. */
export function DealNowPanel({ panel, children, t }: Readonly<{
  panel: NowPanel;
  /** What stopped the deal and has a form of its own: a returned cheque, a deposit to decide about. */
  children?: ReactNode;
  t: T;
}>) {
  const { main, second } = panel;
  return (
    <div data-testid={panel.tone === "STOPPED" ? "deal-stopped" : "deal-next-step"} data-tone={panel.tone}>
      <StatusPanel
        id="deal-now-title"
        turn={panel.turn}
        calm={panel.tone === "DONE"}
        sentence={panel.title}
        className={cn("mt-6", panel.tone === "DONE" && "bg-[#eaf3ee] dark:bg-[#1a2b22]")}
      >
        {panel.why.length > 0 && (
          <div className="-mt-2 max-w-[62ch] space-y-1 @min-[640px]:-mt-3" data-testid="deal-next-step-note">
            {panel.why.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        {panel.denomination && <SettlementDenominationLine detail={panel.denomination} />}
        {(main || second) && (
          <div className="mt-5 flex flex-wrap gap-x-3 gap-y-2.5">
            {main &&
              ("href" in main ? (
                <Link href={main.href} data-testid="deal-next-step-link" className={bigButton}>
                  {main.label}
                </Link>
              ) : (
                <button type="button" data-testid="deal-next-step-action" onClick={main.onPress} className={bigButton}>
                  {main.label}
                </button>
              ))}
            {second && (
              <button
                type="button"
                data-testid="deal-next-step-secondary"
                onClick={second.onPress}
                className={cn(outlineButton, "min-h-[54px] w-full bg-card @min-[640px]:w-auto")}
              >
                {second.label}
              </button>
            )}
          </div>
        )}
        {children}
        {panel.lists.map((list) => (
          <section key={list.id} aria-labelledby={`deal-list-${list.id}`} className="mt-6 border-t pt-4">
            <h3 id={`deal-list-${list.id}`} className="mb-1.5 font-bold">
              {list.title}
            </h3>
            <ul>
              {list.items.map((item) => (
                <Row key={item.id} item={item} t={t} />
              ))}
            </ul>
          </section>
        ))}
      </StatusPanel>
    </div>
  );
}

function Row({ item, t }: Readonly<{ item: MissingItem; t: T }>) {
  return (
    <li
      data-testid={`deal-missing-${item.id}`}
      data-done={item.done}
      className="flex flex-wrap items-start gap-x-3.5 gap-y-1.5 py-2 @min-[640px]:flex-nowrap @min-[640px]:items-center"
    >
      {item.done ? (
        <Check aria-hidden strokeWidth={3} className="mt-1 size-5 shrink-0 text-[#2c664c] @min-[640px]:mt-0 dark:text-[#93d3b2]" />
      ) : (
        <span aria-hidden className="mt-1 size-5 shrink-0 rounded-full border-2 border-muted-foreground @min-[640px]:mt-0" />
      )}
      <div className="min-w-0 flex-[1_0_calc(100%-40px)] @min-[640px]:flex-1">
        <p className="break-words">
          {item.title}
          {!item.detail && (
            <span className="sr-only">, {t(item.done ? "DealPageRowDone" : "DealPageRowMissing")}</span>
          )}
        </p>
        {item.detail && <p className="break-words text-sm text-muted-foreground">{item.detail}</p>}
      </div>
      {item.action && (
        <button
          type="button"
          onClick={item.action.onPress}
          className={cn(outlineButton, "ms-[34px] shrink-0 bg-card px-[18px] @min-[640px]:ms-0")}
        >
          {item.action.label}
          <span className="sr-only">: {item.title}</span>
        </button>
      )}
    </li>
  );
}
