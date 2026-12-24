"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { formOf, readWho, storedTerms, type Company } from "./companyTerms";
import { revisionOf, useOpenedCompany } from "./useOpenedCompany";
import { WhoField, type Kind } from "./WhoField";

type Shared = Readonly<{ company: Company; orgId: Id<"organizations">; onClose: () => void }>;

/** Takes the company out of new quotes. The server calls it deleting, but keeps the row and its terms. */
export function StopDialog({ company, orgId, onClose }: Shared) {
  const { t } = useLanguage();
  const stop = useMutation(api.finance.deleteCompany);
  return (
    <SettingsDialog
      title={t("FinCoStopTitle")}
      name={company.name}
      note={t("FinCoStopNote")}
      ok={t("FinCoStop")}
      onSave={async () => {
        await stop({ id: company._id, orgId });
        return interpolate(t("FinCoStopped"), { name: inText(company.name) });
      }}
      onClose={onClose}
    />
  );
}

/**
 * Brings a stopped company back with its stored terms. It always shows who the company accepts: when
 * nobody was left the server stopped it with an empty list, which on an active company means everyone.
 */
export function BringBackDialog({ company, orgId, kinds, onClose }: Shared & Readonly<{ kinds: readonly Kind[] | undefined }>) {
  const { t } = useLanguage();
  const update = useMutation(api.finance.updateCompany);
  const { opened, form, setForm, renewedNote, offerLatest } = useOpenedCompany(company, formOf);
  const [problem, setProblem] = useState<string>();

  async function save(): Promise<SaveAnswer> {
    const who = readWho(form, kinds && new Set(kinds.map((kind) => kind.id)));
    if ("problem" in who) {
      setProblem(t(who.problem));
      return false;
    }
    setProblem(undefined);
    await update({
      ...storedTerms(opened),
      id: opened._id,
      orgId,
      expectedEditRevision: revisionOf(opened),
      isActive: true,
      acceptedStatuses: who.accepted,
    });
    return interpolate(t("FinCoBack"), { name: inText(opened.name) });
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
