"use client";
import { useId, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { SettingsDialog, sameName, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { ListBones, RowActions, SettingsList, SettingsRow } from "@/components/settings/SettingsList";
import { inText } from "@/components/settings/settingsChange";
import { ChoiceField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Company } from "./companyTerms";

type Paper = Doc<"companyDocumentRules">;

/** The papers a customer brings: for one finance company, or for all of them. */
export function Papers({ orgId, companies }: Readonly<{
  orgId: Id<"organizations">;
  /** Undefined while they load: the papers are shown anyway. */
  companies: readonly Company[] | undefined;
}>) {
  const { t } = useLanguage();
  const id = useId();
  const papers = useQuery(api.documents.listRules, { orgId });
  const [asking, setAsking] = useState<"add" | Paper | null>(null);
  const close = () => setAsking(null);
  function whose({ companyId }: Paper) {
    if (!companyId) return t("FinCoPaperAll");
    if (!companies) return undefined;
    return <bdi>{companies.find((company) => company._id === companyId)?.name ?? t("FinCoPaperUnknown")}</bdi>;
  }
  return (
    <section aria-labelledby={id}>
      <SectionHead
        id={id}
        title={t("FinCoPapers")}
        note={t(papers?.length === 0 ? "FinCoPapersNone" : "FinCoPapersNote")}
        action={
          papers &&
          companies && (
            <button type="button" onClick={() => setAsking("add")} className={outlineButton}>
              {t("FinCoPaperAdd")}
            </button>
          )
        }
      />
      {!papers && <ListBones />}
      {!!papers?.length && (
        <SettingsList>
          {papers.map((paper) => (
            <SettingsRow
              key={paper._id}
              name={paper.documentName}
              note={whose(paper)}
              status={
                paper.isRequired ? { tone: "warning", text: t("FinCoPaperRequired") } : { tone: "quiet", text: t("FinCoPaperIfAny") }
              }
            >
              {paper.description && (
                <p>
                  <bdi>{paper.description}</bdi>
                </p>
              )}
              {paper.isRequired && <p className="text-muted-foreground">{t("FinCoPaperRequiredNow")}</p>}
              <RowActions>
                <button type="button" onClick={() => setAsking(paper)} className={outlineButton}>
                  {t("FinCoPaperRemove")}
                </button>
              </RowActions>
            </SettingsRow>
          ))}
        </SettingsList>
      )}
      {asking === "add" && papers && companies && <AddPaperDialog orgId={orgId} papers={papers} companies={companies} onClose={close} />}
      {asking && asking !== "add" && <RemovePaperDialog orgId={orgId} paper={asking} onClose={close} />}
    </section>
  );
}

function AddPaperDialog({ orgId, papers, companies, onClose }: Readonly<{
  orgId: Id<"organizations">;
  papers: readonly Paper[];
  companies: readonly Company[];
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const add = useMutation(api.documents.addRule);
  const [name, setName] = useState("");
  const [whose, setWhose] = useState("");
  const [need, setNeed] = useState<"required" | "ifAny" | null>(null);
  const [description, setDescription] = useState("");
  const [problems, setProblems] = useState<{ name?: string; need?: string }>({});

  async function save(): Promise<SaveAnswer> {
    const documentName = name.trim();
    const companyId = companies.find((company) => company._id === whose)?._id;
    const isTaken = papers.some((paper) => paper.companyId === companyId && sameName(paper.documentName, documentName));
    const nameProblem = documentName ? (isTaken ? t("FinCoPaperTaken") : undefined) : t("SetListNeedName");
    setProblems({ name: nameProblem, need: need ? undefined : t("FinCoNeedAnswer") });
    if (nameProblem || !need) return false;
    const about = description.trim();
    await add({
      orgId,
      documentName,
      isRequired: need === "required",
      ...(companyId ? { companyId } : {}),
      ...(about ? { description: about } : {}),
    });
    return interpolate(t("SetListAdded"), { name: inText(documentName) });
  }
  return (
    <SettingsDialog title={t("FinCoPaperAddTitle")} note={t("FinCoPaperAddNote")} ok={t("FinCoPaperAdd")} onSave={save} onClose={onClose}>
      <TextField wide label={t("FinCoPaperName")} value={name} onChange={setName} error={problems.name} />
      <SelectField
        wide
        label={t("FinCoPaperWhose")}
        value={whose}
        onChange={setWhose}
        options={[["", t("FinCoPaperAll")], ...companies.map((company) => [company._id, company.name] as const)]}
      />
      <ChoiceField
        wide
        label={t("FinCoPaperNeed")}
        value={need}
        onChange={setNeed}
        options={[
          ["required", t("FinCoPaperRequired")],
          ["ifAny", t("FinCoPaperIfAny")],
        ]}
        hint={t("FinCoPaperNeedHint")}
        error={problems.need}
      />
      <TextField wide optional label={t("FinCoPaperAbout")} value={description} onChange={setDescription} />
    </SettingsDialog>
  );
}

function RemovePaperDialog({ orgId, paper, onClose }: Readonly<{ orgId: Id<"organizations">; paper: Paper; onClose: () => void }>) {
  const { t } = useLanguage();
  const remove = useMutation(api.documents.removeRule);
  return (
    <SettingsDialog
      title={t("FinCoPaperRemoveTitle")}
      name={paper.documentName}
      note={t("FinCoPaperRemoveNote")}
      ok={t("FinCoPaperRemove")}
      onSave={async () => {
        await remove({ orgId, ruleId: paper._id });
        return interpolate(t("SetListDeleted"), { name: inText(paper.documentName) });
      }}
      onClose={onClose}
    />
  );
}
