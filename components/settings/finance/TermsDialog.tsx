"use client";
import { useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, sameName, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { formOf, readTerms, type Company, type Kinds, type Problems, type TermsField, type TermsForm } from "./companyTerms";
import { TermsFields } from "./TermsFields";
import { useOpenedCompany } from "./useOpenedCompany";
import { useOpenedCurrency } from "./useOpenedCurrency";
import { useSendTerms } from "./useSendTerms";

type Shared = Readonly<{
  orgId: Id<"organizations">;
  /** Every company on the page, for the names already taken. */
  companies: readonly Company[];
  kinds: Kinds;
  /** The dealership's now. */
  currency: string;
  onClose: () => void;
}>;

/** Reads the form on the press only: until then nothing is called wrong. */
function useTermsCheck({ companies, kinds, currency }: Pick<Shared, "companies" | "kinds" | "currency">) {
  const { t } = useLanguage();
  const [problems, setProblems] = useState<Problems>({});
  function check(form: TermsForm, setForm: (form: TermsForm) => void, company?: Company) {
    const read = readTerms({ form, company, kinds, currency });
    if (read.kindsLeft) setForm({ ...form, kinds: read.kindsLeft });
    const name = form.name.trim();
    // A name left alone stays allowed, even beside an old twin.
    const isTaken =
      name !== (company?.name.trim() ?? "") &&
      companies.some((other) => other._id !== company?._id && sameName(other.name, name));
    const found: Problems = isTaken ? { ...read.problems, name: "SetListTakenName" } : read.problems;
    setProblems(found);
    return { terms: isTaken ? undefined : read.terms, changed: read.changed };
  }
  const problemWith = (field: TermsField) => {
    const key = problems[field];
    return key && t(key);
  };
  return { check, problemWith, forget: () => setProblems({}) };
}

export function AddCompanyDialog({ orgId, companies, kinds, currency: live, onClose }: Shared) {
  const { t } = useLanguage();
  const send = useSendTerms(orgId);
  const [form, setForm] = useState(() => formOf());
  const { currency, refusesCurrency, currencyNote } = useOpenedCurrency(live);
  const { check, problemWith } = useTermsCheck({ companies, kinds, currency });
  async function save(): Promise<SaveAnswer> {
    if (refusesCurrency()) return false;
    const { terms } = check(form, setForm);
    if (!terms) return false;
    await send.add(terms);
    return interpolate(t("SetListAdded"), { name: inText(terms.name) });
  }
  return (
    <SettingsDialog title={t("FinCoAddTitle")} note={t("FinCoAddNote")} ok={t("FinCoAdd")} onSave={save} onClose={onClose}>
      <TermsFields orgId={orgId} form={form} kinds={kinds} currency={currency} problemWith={problemWith} onChange={setForm} />
      {currencyNote}
    </SettingsDialog>
  );
}

export function TermsDialog({ company, orgId, companies, kinds, currency: live, onClose }: Shared & Readonly<{ company: Company }>) {
  const { t } = useLanguage();
  const send = useSendTerms(orgId);
  const { opened, form, setForm, renewedNote, offerLatest } = useOpenedCompany(company, formOf);
  const { currency, refusesCurrency, currencyNote } = useOpenedCurrency(live);
  const { check, problemWith, forget } = useTermsCheck({ companies, kinds, currency });
  async function save(): Promise<SaveAnswer> {
    if (refusesCurrency()) return false;
    const { terms, changed } = check(form, setForm, opened);
    if (!terms) return false;
    if (!changed) return null;
    await send.change(opened, terms);
    return interpolate(t("FinCoSaved"), { name: inText(terms.name) });
  }
  return (
    <SettingsDialog
      title={t("FinCoTermsTitle")}
      name={opened.name}
      note={t("FinCoTermsNote")}
      ok={t("FinCoTermsOk")}
      onSave={save}
      onClose={onClose}
      afterRefusal={(clear) =>
        offerLatest(() => {
          forget();
          clear();
        })
      }
    >
      {renewedNote}
      <TermsFields orgId={orgId} form={form} opened={opened} kinds={kinds} currency={currency} problemWith={problemWith} onChange={setForm} />
      {currencyNote}
    </SettingsDialog>
  );
}
