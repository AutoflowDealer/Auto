"use client";
import { useState } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { EmptyList } from "@/components/settings/SettingsList";
import { calculateCommissionFromTiers } from "@/lib/commissionRule";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { StepDialog } from "./StepDialog";
import { profitIn, stepLines, type Step, type StepLine } from "./steps";
import { useStepWords } from "./useStepWords";

const RULE_ID = "commission-rule";

/** The steps of the rule, lowest first, each with what it gives on one profit. */
export function StepsList({ steps, isUsed, currency, onSend }: Readonly<{
  steps: readonly Step[];
  /** False while another method runs: the steps can be got ready, and the list says they do not count yet. */
  isUsed: boolean;
  currency: string;
  /** Saves the whole list. */
  onSend: (steps: Step[]) => Promise<unknown>;
}>) {
  const { t } = useLanguage();
  const { money, limit, when } = useStepWords(currency);
  const [open, setOpen] = useState<{ step?: Step } | null>(null);
  const lines = stepLines(steps);
  const lowest = lines[0]?.from;
  const noteOf = (line: StepLine): string | undefined => {
    if (line.unused) return t("SetComStepRepeated");
    const profit = profitIn(line, currency);
    if (profit === undefined) return undefined;
    const share = calculateCommissionFromTiers(profit, [...steps]);
    return interpolate(t("SetComStepExample"), { profit: money(profit), share: money(share) });
  };
  const add = (
    <button type="button" onClick={() => setOpen({})} className={outlineButton}>
      {t("SetComAdd")}
    </button>
  );
  return (
    <section aria-labelledby={lines.length ? RULE_ID : undefined}>
      {lines.length === 0 ? (
        <EmptyList title={t("SetComEmptyTitle")} note={t(isUsed ? "SetComEmptyNote" : "SetComIdleHint")}>
          {add}
        </EmptyList>
      ) : (
        <>
          <SectionHead
            id={RULE_ID}
            title={t(isUsed ? "SetComRule" : "SetComIdleTitle")}
            note={isUsed ? undefined : t("SetComIdleHint")}
            action={add}
          />
          <ul className="border-t">
            {lowest !== undefined && (
              <li className="flex min-h-16 flex-wrap items-center justify-between gap-x-5 border-b px-1 py-3">
                <span className="text-[1.0625rem] font-bold">{interpolate(t("SetComStepUnder"), { to: limit(lowest) })}</span>
                <span className="text-muted-foreground">{t("SetComNone")}</span>
              </li>
            )}
            {lines.map((line, at) => {
              const note = noteOf(line);
              return (
                <li key={at} className="flex min-h-16 flex-wrap items-center gap-x-5 gap-y-2 border-b px-1 py-3">
                  <div className="min-w-0 grow basis-full @min-[560px]:basis-56">
                    <p className="text-[1.0625rem] font-bold leading-normal">{when(line)}</p>
                    {note && <p className="text-[0.9375rem] text-muted-foreground">{note}</p>}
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
      {open && (
        <StepDialog steps={steps} step={open.step} isUsed={isUsed} currency={currency} onSend={onSend} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}
