"use client";
import { useState, type ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { FirstField } from "@/components/settings/FirstField";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { typedOver } from "@/components/settings/typedOver";
import { NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import type { Id } from "@/convex/_generated/dataModel";
import { cleanDraft, draftOf, EMPTY_DRAFT, type Branch, type BranchDraft } from "./branchRecord";
import { useManagers } from "./useBranchReads";

const isSame = (one: string, other: string) => one.trim().toLowerCase() === other.trim().toLowerCase();

/** Asks about a new branch, or shows what is stored about `branch` to change it. */
export function BranchDialog({ orgId, branch, others, title, note, ok, onSave, onClose, children }: Readonly<{
  orgId: Id<"organizations">;
  branch?: Branch;
  /** The names of the other branches: two alike could not be told apart. */
  others: readonly string[];
  title: string;
  note?: string;
  ok: string;
  /** Saves it, and answers what to say. Not called when nothing changed. */
  onSave: (draft: BranchDraft) => Promise<string>;
  onClose: () => void;
  /** One more field, under the others. */
  children?: ReactNode;
}>) {
  const { t } = useLanguage();
  const stored = branch ? draftOf(branch) : EMPTY_DRAFT;
  const [opened] = useState(stored);
  // Only what was typed here: what a colleague changes meanwhile in another field is not put back.
  const [typed, setTyped] = useState<Partial<BranchDraft>>({});
  const [problem, setProblem] = useState<string>();
  const draft = { ...stored, ...typed };
  const write = (change: Partial<BranchDraft>) => setTyped((before) => ({ ...before, ...change }));

  async function save() {
    const wanted = cleanDraft(typedOver(stored, opened, typed, cleanDraft));
    const found = problemWith(wanted.name);
    setProblem(found);
    if (found) return false;
    const now = cleanDraft(stored);
    const isChanged = (Object.keys(now) as (keyof BranchDraft)[]).some((key) => wanted[key] !== now[key]);
    return isChanged ? onSave(wanted) : null;
  }
  function problemWith(name: string) {
    if (!name.trim()) return t("SetListNeedName");
    const isTaken = !isSame(name, stored.name) && others.some((other) => isSame(other, name));
    return isTaken ? t("SetListTakenName") : undefined;
  }

  return (
    <SettingsDialog title={title} name={branch?.name} note={note} ok={ok} onSave={save} onClose={onClose}>
      <FirstField>
        <TextField label={t("SetBranchName")} value={draft.name} onChange={(name) => write({ name })} error={problem} />
        <ManagerField orgId={orgId} branch={branch} value={draft.managerId} onChange={(managerId) => write({ managerId })} />
        <TextField
          optional
          label={t("SetBranchAddress")}
          placeholder={t("SetBranchAddressHint")}
          value={draft.address}
          onChange={(address) => write({ address })}
        />
        <TextField optional label={t("SetBranchPhone")} value={draft.phone} onChange={(phone) => write({ phone })} />
        <NoteField optional label={t("SetBranchPhonesLabel")} value={draft.otherPhones} onChange={(otherPhones) => write({ otherPhones })} />
        {children}
      </FirstField>
    </SettingsDialog>
  );
}

function ManagerField({ orgId, branch, value, onChange }: Readonly<{
  orgId: Id<"organizations">;
  branch?: Branch;
  value: Id<"users"> | null;
  onChange: (id: Id<"users"> | null) => void;
}>) {
  const { t } = useLanguage();
  const team = useManagers(orgId);
  const now = branch?.managerId;
  // Whoever manages it now stays a choice, also when the list has not come, or does not reach them.
  const isListed = team.managers.some((person) => person.id === now);
  const people = branch && now && !isListed ? [{ id: now, name: branch.managerName }, ...team.managers] : team.managers;
  const hint = {
    loading: t("SetBranchTeamLoading"),
    failed: t("SetBranchTeamFailed"),
    ready: team.isWhole ? t("SetBranchWhoListed") : t("SetBranchTeamMore"),
  }[team.state];
  return (
    <div className="min-w-0">
      <SelectField
        optional
        label={t("SetBranchWhoManages")}
        value={value ?? ""}
        onChange={(id) => onChange(people.find((person) => person.id === id)?.id ?? null)}
        options={[["", t("SetBranchNoManager")], ...people.map((person) => [person.id, person.name] as const)]}
      />
      <p role="status" className="mt-1 text-[0.9375rem] text-muted-foreground">
        {hint}
      </p>
    </div>
  );
}
