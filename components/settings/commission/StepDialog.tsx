"use client";
import { useState } from "react";
import { ConvexError } from "convex/values";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { ChoiceField, TextField } from "@/components/tasks/TaskFields";
import { calculateCommissionFromTiers } from "@/lib/commissionRule";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayLabel } from "@/lib/moneyDisplay";
import { formOfStep, inOrder, profitIn, readStep, sameSteps, stepLines, type Step, type StepProblems } from "./steps";
import { useStepWords } from "./useStepWords";

/**
 * A new step, or `step` changed or taken away. The server replaces the whole list, so nothing is sent
 * when the stored list is no longer the one the dialog opened on. Two saves in the same moment can
 * still overwrite each other: only the server can close that.
 */
export function StepDialog({ steps, step, isUsed, currency, onSend, onClose }: Readonly<{
  /** The stored list, as it is now. */
  steps: readonly Step[];
  step?: Step;
  /** Whether the ledger works by the steps now. */
  isUsed: boolean;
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
      <Effect
        isUsed={isUsed}
        before={opened.steps}
        after={next}
        removed={isRemoving ? opened.step : undefined}
        added={read.step}
        currency={currency}
      />
    </SettingsDialog>
  );
}

/** What the change does, on one profit it touches: now, or once the steps start. */
function Effect({ isUsed, before, after, removed, added, currency }: Readonly<{
  isUsed: boolean;
  before: readonly Step[];
  /** Undefined while the fields are not a step yet. */
  after: readonly Step[] | undefined;
  removed?: Step;
  added?: Step;
  currency: string;
}>) {
  const { t } = useLanguage();
  const { money, limit } = useStepWords(currency);
  const lines = stepLines(removed ? before : (after ?? []));
  const touched = lines.find((line) => line.step === (removed ?? added));
  // Undefined too when the currency has no amount inside the step.
  const profit = touched && profitIn(touched, currency);
  const was = calculateCommissionFromTiers(profit ?? 0, [...before]);
  const now = calculateCommissionFromTiers(profit ?? 0, [...(after ?? [])]);
  const lowest = after?.length ? inOrder(after)[0].minProfitAmount : 0;
  return (
    <div aria-live="polite" className="space-y-2 text-muted-foreground sm:col-span-full">
      {!isUsed && <p>{t("SetComIdleNote")}</p>}
      {after?.length === 0 && <p className="font-bold text-foreground">{t(isUsed ? "SetComLastStep" : "SetComIdleLastStep")}</p>}
      {after && after.length > 0 && profit !== undefined && was !== now && (
        <p className="font-bold text-foreground">
          {interpolate(t(isUsed ? "SetComNowThen" : "SetComIdleNowThen"), { profit: money(profit), now: money(now), before: money(was) })}
        </p>
      )}
      {lowest > 0 && <p>{interpolate(t(isUsed ? "SetComUnderNothing" : "SetComIdleUnder"), { from: limit(lowest) })}</p>}
      {isUsed && (
        <>
          <p>{t("SetComFromNow")}</p>
          <p>{t("SetComWaiting")}</p>
        </>
      )}
    </div>
  );
}
