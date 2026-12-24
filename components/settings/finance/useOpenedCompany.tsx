"use client";
import { useState } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Company } from "./companyTerms";

/** A company from before this number was kept counts as 1, as on the server. */
export const revisionOf = (company: Company) => company.editRevision ?? 1;

/**
 * The company as it was when a dialog opened, and the form read from it. A colleague's change reaches
 * `live` at once, but not the form: what is sent has to carry the revision its fields came from. After
 * a refusal the owner may take the latest terms, which clears what was typed.
 */
export function useOpenedCompany<Form>(live: Company, read: (company: Company) => Form) {
  const { t } = useLanguage();
  const [opened, setOpened] = useState(live);
  const [form, setForm] = useState(() => read(live));
  const [renewed, setRenewed] = useState(false);

  function takeLatest(clear: () => void) {
    setOpened(live);
    setForm(read(live));
    setRenewed(true);
    clear();
  }
  return {
    opened,
    form,
    setForm,
    /** Said over the fields once they were read again. */
    renewedNote: renewed && (
      <p role="status" className="font-bold sm:col-span-full">
        {t("FinCoLatestShown")}
      </p>
    ),
    /** For <SettingsDialog afterRefusal>: only when somebody else really changed the company. */
    offerLatest: (clear: () => void) =>
      revisionOf(live) !== revisionOf(opened) && (
        <div className="space-y-2.5 sm:col-span-full">
          <p>{t("FinCoChangedElsewhere")}</p>
          <button type="button" onClick={() => takeLatest(clear)} className={outlineButton}>
            {t("FinCoTakeLatest")}
          </button>
        </div>
      ),
  };
}
