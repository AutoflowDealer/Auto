"use client";
import { useState } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { EmptyList } from "@/components/settings/SettingsList";
import { inText } from "@/components/settings/settingsChange";
import { calculateCommissionFromTiers } from "@/lib/commissionRule";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { StepDialog } from "./StepDialog";
import { profitIn, stepLines, type Step, type StepLine } from "./steps";

const RULE_ID = "commission-rule";

/** The steps of the rule, lowest first, each with what it gives on one profit. */
export function StepsList({ steps, currency, onSend }: Readonly<{
  steps: readonly Step[];
  currency: string;
  /** Saves the whole list. */
  onSend: (steps: Step[]) => Promise<unknown>;
}>) {
  const { t, locale } = useLanguage();
  const [open, setOpen] = useState<{ step?: Step } | null>(null);
  const lines = stepLines(steps);
  const lowest = lines[0]?.from;
  const money = (amount: number) => inText(formatMoneyDisplay(amount, currency, locale));
  const when = ({ from, to }: Pick<StepLine, "from" | "to">) => {
    if (from === undefined) return to === undefined ? t("SetComStepAll") : interpolate(t("SetComStepUnder"), { to: money(to) });
    return to === undefined
      ? interpolate(t("SetComStepFrom"), { from: money(from) })
      : interpolate(t("SetComStepBetween"), { from: money(from), to: money(to) });
  };
  const add = (
    <button type="button" onClick={() => setOpen({})} className={outlineButton}>
      {t("SetComAdd")}
    </button>
  );
  return (
    <section aria-labelledby={lines.length ? RULE_ID : undefined}>
      {lines.length === 0 ? (
        <EmptyList title={t("SetComEmptyTitle")} note={t("SetComEmptyNote")}>
          {add}
        </EmptyList>
      ) : (
        <>
          <SectionHead id={RULE_ID} title={t("SetComRule")} action={add} />
          <ul className="border-t">
            {lowest !== undefined && (
              <li className="flex min-h-16 flex-wrap items-center justify-between gap-x-5 border-b px-1 py-3">
                <span className="text-[1.0625rem] font-bold">{interpolate(t("SetComStepUnder"), { to: money(lowest) })}</span>
                <span className="text-muted-foreground">{t("SetComNone")}</span>
              </li>
            )}
            {lines.map((line, at) => {
              const profit = profitIn(line);
              const share = calculateCommissionFromTiers(profit, [...steps]);
              return (
                <li key={at} className="flex min-h-16 flex-wrap items-center gap-x-5 gap-y-2 border-b px-1 py-3">
                  <div className="min-w-0 grow basis-full @min-[560px]:basis-56">
                    <p className="text-[1.0625rem] font-bold leading-normal">
                      {line.unused ? interpolate(t("SetComStepFrom"), { from: money(line.step.minProfitAmount) }) : when(line)}
                    </p>
                    <p className="text-[0.9375rem] text-muted-foreground">
                      {line.unused
                        ? t("SetComStepRepeated")
                        : interpolate(t("SetComStepExample"), { profit: money(profit), share: money(share) })}
                    </p>
                  </div>
                  <p className="me-auto min-w-24 leading-tight">
                    {/* Not a block of its own: that one would sit on the left in Arabic. */}
                    <bdi className="text-xl font-extrabold">{line.step.commissionPct}%</bdi>
                    <span className="block text-[0.9375rem] text-muted-foreground">{t("SetComOfProfit")}</span>
                  </p>
                  <button
                    type="button"
                    aria-label={`${t("SetComEdit")}: ${when(line)}`}
                    onClick={() => setOpen({ step: line.step })}
                    className={cn(outlineButton, "min-w-20")}
                  >
                    {t("SetComEdit")}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-muted-foreground">{t("SetComRuleNote")}</p>
        </>
      )}
      {open && <StepDialog steps={steps} step={open.step} currency={currency} onSend={onSend} onClose={() => setOpen(null)} />}
    </section>
  );
}
