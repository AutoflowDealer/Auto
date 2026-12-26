"use client";
import { useState } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Company } from "./companyTerms";

/** A company from before this number was kept counts as 1, as on the server. */
export function revisionOf(company: Company) {
  return company.editRevision ?? 1;
}

/** The button that was pressed goes away with the refusal, so the keyboard goes on from the note instead. */
const takeKeyboard = (note: HTMLElement | null) => note?.focus();

/**
 * The company as it was when a dialog opened, and the form read from it. A colleague's change reaches
 * `live` at once, but not the form: what is sent has to carry the revision its fields came from. After
 * a refusal the owner may take the latest terms, which clears what was typed.
 */
export function useOpenedCompany<Form>(live: Company, read: (company: Company) => Form) {
  const { t } = useLanguage();
  const [opened, setOpened] = useState(live);
  const [form, setForm] = useState(() => read(live));
  const [renewals, setRenewals] = useState(0);
  const hasChanged = revisionOf(live) !== revisionOf(opened);

  function takeLatest() {
    setOpened(live);
    setForm(read(live));
    setRenewals((count) => count + 1);
  }
  return {
    opened,
    form,
    setForm,
    /** Whether somebody else changed the company since. */
    hasChanged,
    takeLatest,
    /** Said over the fields once they were read again. */
    renewedNote: renewals > 0 && (
      <p key={renewals} ref={takeKeyboard} tabIndex={-1} role="status" className="font-bold outline-none sm:col-span-full">
        {t("FinCoLatestShown")}
      </p>
    ),
    /** For <SettingsDialog afterRefusal>: only when somebody else really changed the company. */
    offerLatest: (clear: () => void) =>
      hasChanged && (
        <div className="space-y-2.5 sm:col-span-full">
          <p>
            {t("FinCoChangedElsewhere")} {t("FinCoLatestClears")}
          </p>
          <button
            type="button"
            onClick={() => {
              takeLatest();
              clear();
            }}
            className={outlineButton}
          >
            {t("FinCoTakeLatest")}
          </button>
        </div>
      ),
  };
}
