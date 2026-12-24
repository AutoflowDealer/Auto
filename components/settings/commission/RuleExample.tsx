"use client";
import { useState } from "react";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { TextField } from "@/components/tasks/TaskFields";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { exampleOf, readProfit, type Step } from "./steps";

const SENTENCE = {
  ask: "SetComExampleAsk",
  loss: "SetComExampleLoss",
  noSteps: "SetComExampleNoSteps",
  under: "SetComExampleUnder",
  gets: "SetComExample",
} as const;

/** The rule in one sentence, on a profit the owner can change. */
export function RuleExample({ steps, currency }: Readonly<{ steps: readonly Step[]; currency: string }>) {
  const { t, locale } = useLanguage();
  const [typed, setTyped] = useState("1000");
  const profit = readProfit(typed, currency);
  const example = exampleOf(profit, steps);
  const money = (amount: number) => formatMoneyDisplay(amount, currency, locale);
  const values = {
    ...("profit" in example ? { profit: money(example.profit) } : {}),
    ...(example.kind === "gets" ? { share: money(example.share) } : {}),
  };
  return (
    <StatusPanel id="commission-example" sentence={t(SENTENCE[example.kind])} values={values}>
      {/* Said again for each profit tried: a screen reader stays in the field. */}
      <div aria-live="polite">{example.kind === "gets" && <Split profit={example.profit} share={example.share} money={money} />}</div>
      {steps.length > 0 && (
        <div className="mt-5 max-w-[300px]">
          <TextField
            label={interpolate(t("SetComTry"), { currency: moneyDisplayLabel(currency, locale) })}
            value={typed}
            onChange={setTyped}
            inputMode="decimal"
            error={profit === null && typed.trim() ? t("SetComNeedProfit") : undefined}
          />
        </div>
      )}
    </StatusPanel>
  );
}

/** The profit as a bar cut in two, over its two amounts. */
function Split({ profit, share, money }: Readonly<{ profit: number; share: number; money: (amount: number) => string }>) {
  const { t } = useLanguage();
  // An old step can hold more than 100%: the bar is then full, and the amounts say the rest.
  const part = Math.min(100, (share / profit) * 100);
  const amounts = [
    { label: t("SetComGets"), amount: share, dot: "bg-(--show-button)" },
    { label: t("SetComKeeps"), amount: profit - share, dot: "bg-(--show-idle)" },
  ];
  return (
    <>
      <div aria-hidden className="flex h-4 overflow-hidden rounded-full bg-(--show-idle)">
        <div className="bg-(--show-button)" style={{ width: `${part}%` }} />
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-2">
        {amounts.map(({ label, amount, dot }) => (
          <div key={label}>
            <dt className="flex items-center gap-2 text-[0.9375rem] text-muted-foreground">
              <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${dot}`} />
              {label}
            </dt>
            <dd className="text-[1.1875rem] font-extrabold">
              <bdi>{money(amount)}</bdi>
            </dd>
          </div>
        ))}
      </dl>
    </>
  );
}
