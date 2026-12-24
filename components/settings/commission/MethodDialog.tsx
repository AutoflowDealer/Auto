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

const METHODS: readonly CommissionMode[] = ["AUTO_TIERS", "AUTO_MEMBER", "MANUAL"];

/** Asks for another method. It says what the present one is, and what the chosen one will do. */
export function MethodDialog({ orgId, method, hasSteps, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** The one the ledger runs now. */
  method: CommissionMode;
  hasSteps: boolean;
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
  return (
    <SettingsDialog
      title={t("SetComChangeTitle")}
      name={interpolate(t("SetComNow"), { method: t(`SetComMethod_${known}`) })}
      ok={t("SetComChange")}
      onSave={save}
      onClose={onClose}
      afterRefusal={() =>
        isBlocked && (
          <Link href={`/${orgId}/commissions`} className={cn(outlineButton, "justify-self-start sm:col-span-full")}>
            {t("SetComOpenCommissions")}
          </Link>
        )
      }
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
        {chosen && <p className="font-bold text-foreground">{t(`SetComFx_${chosen}`)}</p>}
        {chosen === "AUTO_TIERS" && !hasSteps && <p>{t("SetComFxNoSteps")}</p>}
        <p>{t("SetComWhen")}</p>
      </div>
    </SettingsDialog>
  );
}
