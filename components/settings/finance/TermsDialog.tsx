"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, sameName, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCurrency } from "@/hooks/useCurrency";
import { interpolate } from "@/lib/i18n/interpolate";
import { formOf, readTerms, type Company, type Problems, type TermsField, type TermsForm } from "./companyTerms";
import { TermsFields } from "./TermsFields";
import { revisionOf, useOpenedCompany } from "./useOpenedCompany";
import type { Kind } from "./WhoField";

type Shared = Readonly<{
  orgId: Id<"organizations">;
  /** Every company on the page, for the names already taken. */
  companies: readonly Company[];
  kinds: readonly Kind[] | undefined;
  onClose: () => void;
}>;

/** Reads the form on the press only: until then nothing is called wrong. */
function useTermsCheck({ companies, kinds }: Pick<Shared, "companies" | "kinds">) {
  const { t } = useLanguage();
  const { code } = useCurrency();
  const [problems, setProblems] = useState<Problems>({});
  function check(form: TermsForm, company?: Company) {
    const read = readTerms({ form, company, live: kinds && new Set(kinds.map((kind) => kind.id)), currency: code });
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

export function AddCompanyDialog({ orgId, companies, kinds, onClose }: Shared) {
  const { t } = useLanguage();
  const create = useMutation(api.finance.createCompany);
  const [form, setForm] = useState(() => formOf());
  const { check, problemWith } = useTermsCheck({ companies, kinds });
  async function save(): Promise<SaveAnswer> {
    const { terms } = check(form);
    if (!terms) return false;
    await create({ orgId, ...terms });
    return interpolate(t("SetListAdded"), { name: inText(terms.name) });
  }
  return (
    <SettingsDialog title={t("FinCoAddTitle")} note={t("FinCoAddNote")} ok={t("FinCoAdd")} onSave={save} onClose={onClose}>
      <TermsFields orgId={orgId} form={form} kinds={kinds} problemWith={problemWith} onChange={setForm} />
    </SettingsDialog>
  );
}

export function TermsDialog({ company, orgId, companies, kinds, onClose }: Shared & Readonly<{ company: Company }>) {
  const { t } = useLanguage();
  const update = useMutation(api.finance.updateCompany);
  const { opened, form, setForm, renewedNote, offerLatest } = useOpenedCompany(company, formOf);
  const { check, problemWith, forget } = useTermsCheck({ companies, kinds });
  async function save(): Promise<SaveAnswer> {
    const { terms, changed } = check(form, opened);
    if (!terms) return false;
    if (!changed) return null;
    await update({ id: opened._id, orgId, expectedEditRevision: revisionOf(opened), ...terms });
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
      <TermsFields orgId={orgId} form={form} opened={opened} kinds={kinds} problemWith={problemWith} onChange={setForm} />
    </SettingsDialog>
  );
}
