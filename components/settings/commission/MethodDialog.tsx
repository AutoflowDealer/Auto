"use client";
import { useState } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { COMMISSIONS_NEED_REVIEW, COMMISSIONS_UNPAID, inOurWords } from "@/components/settings/serverSentences";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { ChoiceField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { CommissionMode } from "@/lib/commissionRule";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { stepLines, type Step } from "./steps";
import { useStepWords } from "./useStepWords";

const METHODS: readonly CommissionMode[] = ["AUTO_TIERS", "AUTO_MEMBER", "MANUAL"];

/** Asks for another method. It says what the present one is, and what the chosen one will do. */
export function MethodDialog({ orgId, method, steps, currency, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** The one the ledger runs now. */
  method: CommissionMode;
  /** The stored steps, used or not. */
  steps: readonly Step[];
  currency: string;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const setMethod = useMutation(api.orgSettings.setCommissionMode);
  const [known, setKnown] = useState(method);
  const [chosen, setChosen] = useState<CommissionMode | null>(null);
  const [problem, setProblem] = useState<string>();
  const [isBlocked, setIsBlocked] = useState(false);

  async function save(): Promise<SaveAnswer> {
    setIsBlocked(false);
    if (method !== known) {
      setKnown(method);
      setChosen(null);
      setProblem(interpolate(t("SetComMethodMoved"), { method: t(`SetComMethod_${method}`) }));
      return false;
    }
    setProblem(chosen ? undefined : t("SetComNeedMethod"));
    if (!chosen) return false;
    try {
      await setMethod({ orgId, commissionMode: chosen });
    } catch (error) {
      const words = { [COMMISSIONS_UNPAID]: t("SetComUnpaid"), [COMMISSIONS_NEED_REVIEW]: t("SetComReview") };
      const said = inOurWords(error, words);
      setIsBlocked(said !== error);
      throw said;
    }
    return interpolate(t("SetComMethodSaved"), { method: t(`SetComMethod_${chosen}`) });
  }
  const toCommissions = (
    <Link href={`/${orgId}/commissions`} className={cn(outlineButton, "w-fit justify-self-start sm:col-span-full")}>
      {t("SetComOpenCommissions")}
    </Link>
  );
  return (
    <SettingsDialog
      title={t("SetComChangeTitle")}
      name={interpolate(t("SetComNow"), { method: t(`SetComMethod_${known}`) })}
      ok={t("SetComChange")}
      onSave={save}
      onClose={onClose}
      afterRefusal={() => isBlocked && toCommissions}
    >
      <ChoiceField
        wide
        label={t("SetComChoose")}
        value={chosen}
        onChange={setChosen}
        options={METHODS.filter((one) => one !== known).map((one) => [one, t(`SetComMethod_${one}`)] as const)}
        error={problem}
      />
      <div aria-live="polite" className="space-y-2 text-muted-foreground sm:col-span-full">
        {chosen && (
          <>
            <p className="font-bold text-foreground">{t(`SetComFx_${chosen}`)}</p>
            {chosen === "AUTO_TIERS" && <StartingSteps steps={steps} currency={currency} />}
            <p>{t("SetComFromNow")}</p>
            {known !== "MANUAL" && chosen !== "MANUAL" && <p>{t("SetComWaiting")}</p>}
          </>
        )}
      </div>
      {chosen && known === "MANUAL" && (
        <div className="space-y-3 text-muted-foreground sm:col-span-full">
          <p>{t("SetComLeaveHand")}</p>
          {toCommissions}
        </div>
      )}
    </SettingsDialog>
  );
}

/** The stored steps the ledger starts to use, or that there are none and what a sale then earns. */
function StartingSteps({ steps, currency }: Readonly<{ steps: readonly Step[]; currency: string }>) {
  const { t } = useLanguage();
  const { limit, percent, when } = useStepWords(currency);
  const lines = stepLines(steps);
  if (lines.length === 0) return <p>{t("SetComFxNoSteps")}</p>;
  const lowest = lines[0].from;
  return (
    <>
      <p>{t("SetComFxSteps")}</p>
      <ul className="list-disc space-y-1 ps-5 text-foreground">
        {lines
          .filter((line) => !line.unused)
          .map((line) => (
            <li key={line.step.minProfitAmount}>
              {interpolate(t("SetComFxStep"), { when: when(line), share: percent(line.step.commissionPct) })}
            </li>
          ))}
      </ul>
      {lowest !== undefined && <p>{interpolate(t("SetComUnderNothing"), { from: limit(lowest) })}</p>}
    </>
  );
}
