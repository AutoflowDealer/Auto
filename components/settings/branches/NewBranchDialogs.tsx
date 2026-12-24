"use client";
import { useState } from "react";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { ChoiceField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { BranchDialog } from "./BranchDialog";
import { sentOf } from "./branchRecord";

/** What `branches.migrateToDefaultBranch` calls the branch it makes. */
const FIRST_BRANCH_NAME = "Main Showroom";

/** Asks about a new branch, which can also start closed. */
export function AddBranchDialog({ orgId, names, onAdd, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** The names of the branches there are. */
  names: readonly string[];
  onAdd: (branch: ReturnType<typeof sentOf> & { isActive: boolean }) => Promise<unknown>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  // What the page said when the dialog opened: the new branch may arrive before it closes.
  const [wasEmpty] = useState(names.length === 0);
  const [state, setState] = useState<"open" | "closed">("open");
  return (
    <BranchDialog
      orgId={orgId}
      others={names}
      title={t("SetBranchAddTitle")}
      note={t(wasEmpty ? "SetBranchAddFirstNote" : "SetBranchAddNote")}
      ok={t("SetBranchAdd")}
      onSave={async (draft) => {
        const sent = sentOf(draft);
        await onAdd({ ...sent, isActive: state === "open" });
        return interpolate(t("SetBranchAdded"), { name: inText(sent.name) });
      }}
      onClose={onClose}
    >
      <div className="sm:col-span-full">
        <ChoiceField
          label={t("SetBranchState")}
          value={state}
          onChange={setState}
          options={[
            ["open", t("SetBranchOpen")],
            ["closed", t("SetBranchClosed")],
          ]}
        />
        <p className="mt-1.5 text-[0.9375rem] text-muted-foreground">{t("SetBranchStateNote")}</p>
      </div>
    </BranchDialog>
  );
}

/**
 * Asks before everything goes into a first branch. The server puts it into any branch that already
 * exists, so once a colleague has added one this cannot be sent any more.
 */
export function StartDialog({ hasBranch, onStart, onClose }: Readonly<{
  hasBranch: boolean;
  onStart: () => Promise<unknown>;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  // The branch made here may be on the list before the server has answered.
  const [starting, setStarting] = useState(false);
  if (hasBranch && !starting)
    return (
      <WorkDialog title={t("SetBranchStartLateTitle")} note={t("SetBranchStartLateNote")} onClose={onClose}>
        <button type="button" onClick={onClose} className={mainButton}>
          {t("WorkBack")}
        </button>
      </WorkDialog>
    );
  return (
    <SettingsDialog
      title={t("SetBranchStartTitle")}
      note={interpolate(t("SetBranchStartNote"), { name: inText(FIRST_BRANCH_NAME) })}
      ok={t("SetBranchStartOk")}
      onSave={async () => {
        setStarting(true);
        try {
          await onStart();
        } catch (error) {
          setStarting(false);
          throw error;
        }
        return t("SetBranchStarted");
      }}
      onClose={onClose}
    />
  );
}
