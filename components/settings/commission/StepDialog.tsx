"use client";
import { useState } from "react";
import { ConvexError } from "convex/values";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { ChoiceField, TextField } from "@/components/tasks/TaskFields";
import { calculateCommissionFromTiers } from "@/lib/commissionRule";
import { interpolate } from "@/lib/i18n/interpolate";
import { formatMoneyDisplay, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { formOfStep, inOrder, profitIn, readStep, sameSteps, stepLines, type Step, type StepProblems } from "./steps";

/**
 * A new step, or `step` changed or taken away. The server replaces the whole list, so nothing is sent
 * when the stored list is no longer the one the dialog opened on. Two saves in the same moment can
 * still overwrite each other: only the server can close that.
 */
export function StepDialog({ steps, step, currency, onSend, onClose }: Readonly<{
  /** The stored list, as it is now. */
  steps: readonly Step[];
  step?: Step;
  currency: string;
  onSend: (steps: Step[]) => Promise<unknown>;
  onClose: () => void;
}>) {
  const { t, locale } = useLanguage();
  const [opened] = useState({ steps, step });
  const [what, setWhat] = useState<"change" | "remove">("change");
  const [form, setForm] = useState(() => formOfStep(step));
  const [problems, setProblems] = useState<StepProblems>({});
  const others = opened.steps.filter((one) => one !== opened.step);
  const isRemoving = what === "remove";
  const read = readStep(form, { others, step: opened.step, currency });
  const next = isRemoving ? others : read.step && [...others, read.step];

  async function save(): Promise<SaveAnswer> {
    setProblems(isRemoving ? {} : (read.problems ?? {}));
    if (!next) return false;
    if (sameSteps(next, opened.steps)) return null;
    if (!sameSteps(steps, opened.steps)) throw new ConvexError(t("SetComStepsMoved"));
    await onSend(inOrder(next));
    if (isRemoving) return t("SetComRemoved");
    return t(opened.step ? "SetComChanged" : "SetComAdded");
  }
  const problem = (key: StepProblems[keyof StepProblems]) => key && t(key);
  return (
    <SettingsDialog
      title={t(opened.step ? "SetComEditTitle" : "SetComAdd")}
      ok={t(opened.step ? "SetComEditOk" : "SetComAddOk")}
      onSave={save}
      onClose={onClose}
    >
      {opened.step && (
        <ChoiceField
          wide
          label={t("SetComWhat")}
          value={what}
          onChange={setWhat}
          options={[
            ["change", t("SetComWhatChange")],
            ["remove", t("SetComWhatRemove")],
          ]}
        />
      )}
      {!isRemoving && (
        <>
          <TextField
            label={interpolate(t("SetComLimit"), { currency: moneyDisplayLabel(currency, locale) })}
            value={form.limit}
            onChange={(limit) => setForm({ ...form, limit })}
            inputMode="decimal"
            hint={t("SetComLimitHint")}
            error={problem(problems.limit)}
          />
          <TextField
            label={t("SetComShare")}
            value={form.share}
            onChange={(share) => setForm({ ...form, share })}
            inputMode="decimal"
            error={problem(problems.share)}
          />
        </>
      )}
      <Effect before={opened.steps} after={next} removed={isRemoving ? opened.step : undefined} added={read.step} currency={currency} />
    </SettingsDialog>
  );
}

/** What the change does, on one profit it touches. */
function Effect({ before, after, removed, added, currency }: Readonly<{
  before: readonly Step[];
  /** Undefined while the fields are not a step yet. */
  after: readonly Step[] | undefined;
  removed?: Step;
  added?: Step;
  currency: string;
}>) {
  const { t, locale } = useLanguage();
  const money = (amount: number) => inText(formatMoneyDisplay(amount, currency, locale));
  const lines = stepLines(removed ? before : (after ?? []));
  const touched = lines.find((line) => line.step === (removed ?? added));
  const profit = touched ? profitIn(touched) : 0;
  const was = calculateCommissionFromTiers(profit, [...before]);
  const now = calculateCommissionFromTiers(profit, [...(after ?? [])]);
  const lowest = after?.length ? inOrder(after)[0].minProfitAmount : 0;
  return (
    <div aria-live="polite" className="space-y-2 text-muted-foreground sm:col-span-full">
      {after?.length === 0 && <p className="font-bold text-foreground">{t("SetComLastStep")}</p>}
      {after && after.length > 0 && was !== now && (
        <p className="font-bold text-foreground">
          {interpolate(t("SetComNowThen"), { profit: money(profit), now: money(now), before: money(was) })}
        </p>
      )}
      {lowest > 0 && <p>{interpolate(t("SetComUnderNothing"), { from: money(lowest) })}</p>}
      <p>{t("SetComWhen")}</p>
    </div>
  );
}
