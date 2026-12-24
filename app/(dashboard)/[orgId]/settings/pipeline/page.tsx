"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { PersonShape } from "@/components/page-kit/CarShape";
import { PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { ReadyListButton } from "@/components/settings/ReadyListButton";
import { MoveDialog, NameDialog, SettingsDialog } from "@/components/settings/SettingsDialog";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { EmptyList, ListBones, RowActions, SettingsList, SettingsRow } from "@/components/settings/SettingsList";
import { ShowHideButton } from "@/components/settings/ShowHideButton";
import { StageColourDialog, StageDot } from "@/components/settings/StageColourDialog";
import { inText, withGroupReordered } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Doc, Id } from "@/convex/_generated/dataModel";
import { translatePipelineStageLabel } from "@/lib/i18n/defaultLabels";
import { interpolate } from "@/lib/i18n/interpolate";

type Stage = Doc<"orgPipelineStages">;
type Asking = { about: Id<"orgPipelineStages">; what: "name" | "colour" | "move" | "hide" };

const isFinished = (stage: Stage) => stage.stageKey === "WON" || stage.stageKey === "LOST";
/** New leads start in one and finished leads end in the others, hidden or not: hiding them is not offered. */
const isFixed = (stage: Stage) => stage.stageKey === "NEW" || isFinished(stage);
/** Stages the system itself can still put leads in, hidden or not. */
const STILL_FILLED: readonly string[] = ["CONTACTED", "TEST_DRIVE", "NEGOTIATION"];

export default function PipelineSettingsPage() {
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("SetStagesTitle")} failed={t("SetStagesFailed")}>
      <PageHead title={t("SetStagesTitle")} note={t("SetStagesNote")} />
      <Stages />
    </SettingsFrame>
  );
}

function Stages() {
  const { activeOrgId: orgId } = useOrg();
  const { t } = useLanguage();
  const stages = useQuery(api.orgPipelineStages.list, orgId ? { orgId } : "skip");
  const update = useMutation(api.orgPipelineStages.update);
  const reorder = useMutation(api.orgPipelineStages.reorder);
  const [asking, setAsking] = useState<Asking | null>(null);

  if (!orgId || !stages) return <ListBones />;
  if (stages.length === 0) return <NoStages orgId={orgId} />;

  /** The same name the leads pages show: the dealer's own, or the ready one in this language. */
  const nameOf = (stage: Stage) => {
    const label = stage.label.trim();
    const isOwn = label !== "" && translatePipelineStageLabel(label, "ar") === label;
    return isOwn ? label : t(`ProspectStage_${stage.stageKey}`);
  };
  const open = stages.filter((stage) => !isFinished(stage));
  const about = stages.find((stage) => stage._id === asking?.about);
  const row = (stage: Stage) => (
    <StageRow
      key={stage._id}
      stage={stage}
      name={nameOf(stage)}
      canMove={!isFinished(stage) && open.length > 1}
      onAsk={(what) => setAsking({ about: stage._id, what })}
      onShow={() => update({ orgId, stageId: stage._id, isActive: true })}
    />
  );

  const close = () => setAsking(null);
  const dialog = () => {
    if (!asking || !about) return null;
    const stageId = about._id;
    const name = nameOf(about);
    switch (asking.what) {
      case "name":
        return (
          <NameDialog
            title={t("SetStageRenameTitle")}
            name={name}
            note={t("SetStageRenameNote")}
            label={t("SetListNewName")}
            ok={t("SetListRenameOk")}
            taken={stages.filter((stage) => stage._id !== stageId).map(nameOf)}
            refuse={(label) => (nameOf({ ...about, label }) === label ? undefined : t("SetStageReadyName"))}
            onSave={async (label) => {
              await update({ orgId, stageId, label });
              return interpolate(t("SetListRenamed"), { name: inText(label) });
            }}
            onClose={close}
          />
        );
      case "colour":
        return <StageColourDialog name={name} colour={about.color} onSave={(color) => update({ orgId, stageId, color })} onClose={close} />;
      case "move":
        return (
          <MoveDialog
            rows={open.map((stage) => ({ id: stage._id, name: nameOf(stage) }))}
            id={stageId}
            note={t("SetStageMoveNote")}
            onMove={(ordered) => reorder({ orgId, orderedIds: withGroupReordered(stages.map((stage) => stage._id), ordered) })}
            onClose={close}
          />
        );
      case "hide":
        return (
          <SettingsDialog
            title={t("SetStageHideTitle")}
            name={name}
            note={[t("SetStageHideNote"), stillFilled(about, t)].filter(Boolean).join(" ")}
            ok={t("SetListHide")}
            onSave={async () => {
              await update({ orgId, stageId, isActive: false });
              return interpolate(t("SetListHid"), { name: inText(name) });
            }}
            onClose={close}
          />
        );
    }
  };

  return (
    <>
      <SettingsList title={t("SetStagesOpen")}>{open.map(row)}</SettingsList>
      <SettingsList title={t("SetStagesFinished")}>{stages.filter(isFinished).map(row)}</SettingsList>
      <p className="text-[0.9375rem] text-muted-foreground">{t("SetStagesNoAdding")}</p>
      {dialog()}
    </>
  );
}

const stillFilled = (stage: Stage, t: (key: string) => string) =>
  STILL_FILLED.includes(stage.stageKey) ? t(`SetStageStill_${stage.stageKey}`) : "";

function StageRow({ stage, name, canMove, onAsk, onShow }: Readonly<{
  stage: Stage;
  name: string;
  canMove: boolean;
  onAsk: (what: Asking["what"]) => void;
  onShow: () => Promise<unknown>;
}>) {
  const { t } = useLanguage();
  const fixed = isFixed(stage);

  function status() {
    if (!stage.isActive) return { tone: fixed ? "warning" : "quiet", text: t("SetListHidden") } as const;
    return fixed ? ({ tone: "quiet", text: t("SetStagesFixed") } as const) : ({ tone: "good", text: t("SetListShown") } as const);
  }
  function words() {
    if (fixed) return [t(`SetStageFixed_${stage.stageKey}`), stage.isActive ? "" : t("SetStageFixedHidden")];
    return stage.isActive ? [] : [t("SetStageHiddenNow"), stillFilled(stage, t)];
  }
  const said = words().filter(Boolean).join(" ");
  return (
    <SettingsRow name={name} mark={<StageDot colour={stage.color} />} status={status()}>
      {said && <p className="text-muted-foreground">{said}</p>}
      <RowActions>
        <button type="button" onClick={() => onAsk("name")} className={outlineButton}>
          {t("SetListRename")}
        </button>
        <button type="button" onClick={() => onAsk("colour")} className={outlineButton}>
          {t("SetStageColour")}
        </button>
        {canMove && (
          <button type="button" onClick={() => onAsk("move")} className={outlineButton}>
            {t("SetListMove")}
          </button>
        )}
        <ShowHideButton
          name={name}
          shown={stage.isActive}
          onHide={fixed ? undefined : () => onAsk("hide")}
          onShow={onShow}
        />
      </RowActions>
    </SettingsRow>
  );
}

function NoStages({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const seed = useMutation(api.orgPipelineStages.seed);
  return (
    <EmptyList
      picture={
        <>
          <PersonShape tone="idle" />
          <PersonShape tone="accent" />
          <PersonShape tone="idle" />
        </>
      }
      title={t("SetStagesEmptyTitle")}
      note={t("SetStagesEmptyNote")}
    >
      <ReadyListButton onUse={() => seed({ orgId })}>{t("SetStagesUseReady")}</ReadyListButton>
    </EmptyList>
  );
}
