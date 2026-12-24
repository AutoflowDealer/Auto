"use client";
import { useState, type Dispatch, type SetStateAction } from "react";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { CustomFieldsSection, type OwnFieldsDraft } from "./CustomFieldsSection";

/**
 * The dealership's own fields inside an editor. The rest of the form saves without them, but the draft is
 * the editor's: when they cannot be read, what was typed stays, and saving it fails instead of passing by.
 */
export function OwnFields({ orgId, entityType, entityId, draft, setDraft }: Readonly<{
  orgId: string;
  entityType: "customer" | "lead";
  entityId?: string;
  draft: OwnFieldsDraft;
  setDraft: Dispatch<SetStateAction<OwnFieldsDraft>>;
}>) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const hidden = draft.edits === null && (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-(--show-panel) px-4 py-3 sm:col-span-full">
      <p>{t("FolkFieldsHidden")}</p>
      <button type="button" onClick={() => setAttempt((held) => held + 1)} className={outlineButton}>
        {t("FolkFieldsShow")}
      </button>
    </div>
  );
  return (
    <OptionalWidgetBoundary widget={`${entityType}-custom-fields`} resetKey={String(attempt)} fallback={hidden}>
      <div className="empty:hidden sm:col-span-full">
        <CustomFieldsSection orgId={orgId} entityType={entityType} entityId={entityId} draft={draft} setDraft={setDraft} />
      </div>
    </OptionalWidgetBoundary>
  );
}
