"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { ChoiceField, TextField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCurrency } from "@/hooks/useCurrency";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayLabel } from "@/lib/moneyDisplay";
import { readNumber, storedTerms, type Answer, type Company } from "./companyTerms";
import { revisionOf, useOpenedCompany } from "./useOpenedCompany";

type FeeForm = { charges: Answer; amount: string };
const feeOf = ({ adminFees }: Company): FeeForm => {
  if (adminFees === undefined) return { charges: "", amount: "" };
  return adminFees === 0 ? { charges: "no", amount: "" } : { charges: "yes", amount: String(adminFees) };
};

/** The one answer a quote cannot be saved without. "It takes no fee" is an answer too, and is stored as 0. */
export function FeeDialog({ company, orgId, onClose }: Readonly<{
  company: Company;
  orgId: Id<"organizations">;
  onClose: () => void;
}>) {
  const { t, locale } = useLanguage();
  const { code } = useCurrency();
  const update = useMutation(api.finance.updateCompany);
  const { opened, form, setForm, renewedNote, offerLatest } = useOpenedCompany(company, feeOf);
  const [problems, setProblems] = useState<{ charges?: string; amount?: string }>({});

  async function save(): Promise<SaveAnswer> {
    setProblems({});
    if (form.charges === "") {
      setProblems({ charges: t("FinCoNeedAnswer") });
      return false;
    }
    const typed = readNumber("adminFees", form.amount, undefined, code);
    const adminFees = form.charges === "no" ? 0 : typed.value;
    if (adminFees === undefined) {
      setProblems({ amount: t(typed.problem ?? "FinCoNeedNumber") });
      return false;
    }
    await update({ ...storedTerms(opened), id: opened._id, orgId, expectedEditRevision: revisionOf(opened), adminFees });
    return interpolate(t("FinCoFeeSaved"), { name: inText(opened.name) });
  }
  return (
    <SettingsDialog
      title={t("FinCoFeeTitle")}
      name={opened.name}
      note={t("FinCoFeeNote")}
      ok={t("FinCoFeeOk")}
      onSave={save}
      onClose={onClose}
      afterRefusal={offerLatest}
    >
      {renewedNote}
      <ChoiceField
        wide
        label={t("FinCoFeeAsk")}
        value={form.charges || null}
        onChange={(charges) => setForm({ ...form, charges })}
        options={[
          ["yes", t("FinCoFeeYes")],
          ["no", t("FinCoFeeNo")],
        ]}
        error={problems.charges}
      />
      {form.charges === "yes" && (
        <TextField
          wide
          label={interpolate(t("FinCoFee"), { currency: moneyDisplayLabel(code, locale) })}
          value={form.amount}
          onChange={(amount) => setForm({ ...form, amount })}
          inputMode="decimal"
          error={problems.amount}
        />
      )}
    </SettingsDialog>
  );
}
