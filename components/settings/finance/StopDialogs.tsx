"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { CompanyFacts } from "./CompanyRow";
import { formOf, readWho, storedTerms, type Company, type Kinds } from "./companyTerms";
import { useOpenedCompany } from "./useOpenedCompany";
import { useSendTerms } from "./useSendTerms";
import { WhoField } from "./WhoField";

type Shared = Readonly<{ company: Company; orgId: Id<"organizations">; kinds: Kinds; onClose: () => void }>;

/**
 * Takes the company out of new quotes. The server calls it deleting, but keeps the row and its terms.
 * It takes no revision, so the page compares: a press on a company that changed only shows how it is now.
 */
export function StopDialog({ company, orgId, kinds, currency, onClose }: Shared & Readonly<{ currency: string }>) {
  const { t } = useLanguage();
  const stop = useMutation(api.finance.deleteCompany);
  const { opened, hasChanged, takeLatest, renewedNote } = useOpenedCompany(company, () => null);

  async function save(): Promise<SaveAnswer> {
    if (hasChanged) {
      takeLatest();
      return false;
    }
    if (!opened.isActive) return null;
    await stop({ id: company._id, orgId });
    return interpolate(t("FinCoStopped"), { name: inText(opened.name) });
  }
  return (
    <SettingsDialog
      title={t("FinCoStopTitle")}
      name={opened.name}
      note={t(opened.isActive ? "FinCoStopNote" : "FinCoStopAlready")}
      ok={t(opened.isActive ? "FinCoStop" : "FinCoStopSeen")}
      onSave={save}
      onClose={onClose}
    >
      {renewedNote && (
        <div className="space-y-3 sm:col-span-full">
          <p role="alert" className="font-bold text-(--show-accent-text)">
            {t("FinCoChangedElsewhere")}
          </p>
          {renewedNote}
          <CompanyFacts company={opened} kinds={kinds} currency={currency} />
        </div>
      )}
    </SettingsDialog>
  );
}

/**
 * Brings a stopped company back with its stored terms. It always shows who the company accepts: when
 * nobody was left the server stopped it with an empty list, which on an active company means everyone.
 */
export function BringBackDialog({ company, orgId, kinds, onClose }: Shared) {
  const { t } = useLanguage();
  const send = useSendTerms(orgId);
  const { opened, form, setForm, renewedNote, offerLatest } = useOpenedCompany(company, formOf);
  const [problem, setProblem] = useState<string>();

  async function save(): Promise<SaveAnswer> {
    const who = readWho(form, kinds);
    if ("problem" in who) {
      setProblem(t(who.problem));
      if (who.left) setForm({ ...form, kinds: who.left });
      return false;
    }
    setProblem(undefined);
    await send.change(opened, { ...storedTerms(opened), isActive: true, acceptedStatuses: who.accepted });
    return interpolate(t(opened.adminFees === undefined ? "FinCoBackNoFee" : "FinCoBack"), { name: inText(opened.name) });
  }
  return (
    <SettingsDialog
      title={t("FinCoBackTitle")}
      name={opened.name}
      note={t("FinCoBackNote")}
      ok={t("FinCoBringBack")}
      onSave={save}
      onClose={onClose}
      afterRefusal={offerLatest}
    >
      {renewedNote}
      <WhoField orgId={orgId} value={form} kinds={kinds} error={problem} onChange={(who) => setForm({ ...form, ...who })} />
    </SettingsDialog>
  );
}
