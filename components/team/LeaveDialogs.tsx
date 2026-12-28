"use client";
import { useState } from "react";
import { useAction, useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { ChoiceField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { RolesUnread } from "./RoleDialog";
import { answered, nameOf, roleLabel, rolesBelowOwner, type Person, type Role, type SideRead } from "./teamFacts";
import { refusalKey } from "./teamRefusals";

type Props = Readonly<{ orgId: Id<"organizations">; person: Person; over: boolean; onClose: () => void }>;

/** Each line is what convex/memberships.ts does: `createOrReuseMembershipOffboardingJob` and the job after it. */
export function RemoveDialog({ orgId, person, self, over, onClose }: Props & Readonly<{ self: boolean }>) {
  const { t } = useLanguage();
  const remove = useAction(api.memberships.remove);
  const name = nameOf(person, t);
  async function save(): Promise<SaveAnswer> {
    const job = await remove({ orgId, membershipId: person._id });
    // Access has stopped by now. The rest is a job of the server. It decides about the login only when it runs,
    // whatever this answer says about it, so until it has ended nothing is said about the login.
    return interpolate(t(job.status === "SUCCEEDED" ? "CrewRemoved" : "CrewRemovedAccess"), { name: inText(name) });
  }
  return (
    <SettingsDialog
      title={self ? t("CrewRemoveTitleSelf") : interpolate(t("CrewRemoveTitle"), { name: inText(name) })}
      ok={t("CrewRemoveOk")}
      onSave={save}
      onClose={onClose}
      over={over}
      sayRefusal={(error) => t(refusalKey(error))}
    >
      <ul className="list-disc space-y-1.5 ps-5 sm:col-span-full">
        <li>{t(self ? "CrewRemoveAccessSelf" : "CrewRemoveAccess")}</li>
        <li>{t(self ? "CrewRemoveWorkSelf" : "CrewRemoveWork")}</li>
        <li>{t(self ? "CrewRemoveLoginSelf" : "CrewRemoveLogin")}</li>
        <li className="font-bold">{t(self ? "CrewRemoveUndoSelf" : "CrewRemoveUndo")}</li>
      </ul>
    </SettingsDialog>
  );
}

/** `transferOwnership`: this person becomes an owner and the caller takes another role, both or neither. */
export function HandOverDialog({ orgId, person, roles, over, onClose }: Props & Readonly<{ roles: SideRead<Role[]> }>) {
  const { t } = useLanguage();
  const transfer = useMutation(api.memberships.transferOwnership);
  // Never chosen for the owner: it decides what they can still do a moment later.
  const [mine, setMine] = useState<Id<"roles"> | null>(null);
  const [tried, setTried] = useState(false);
  const known = answered(roles);
  const choices = known && rolesBelowOwner(known);
  const chosen = choices?.find((role) => role._id === mine);
  const name = nameOf(person, t);
  async function save(): Promise<SaveAnswer> {
    setTried(!chosen);
    if (!chosen) return false;
    await transfer({ orgId, targetMembershipId: person._id, currentOwnerNewRoleId: chosen._id });
    return interpolate(t("CrewHandDone"), { name: inText(name), role: inText(roleLabel(chosen.name, t)) });
  }
  return (
    <SettingsDialog
      title={interpolate(t("CrewHandTitle"), { name: inText(name) })}
      ok={t("CrewHandOpen")}
      onSave={save}
      onClose={onClose}
      over={over}
      sayRefusal={(error) => t(refusalKey(error))}
    >
      <ul className="list-disc space-y-1.5 ps-5 sm:col-span-full">
        <li>{interpolate(t("CrewHandGets"), { name: inText(name) })}</li>
        <li className="font-bold">{t("CrewHandLose")}</li>
      </ul>
      <RolesUnread roles={roles} />
      {choices?.length === 0 && <p className="sm:col-span-full">{t("CrewRoleNoneLeft")}</p>}
      {choices && choices.length > 0 && (
        <ChoiceField
          wide
          label={t("CrewHandMine")}
          value={chosen?._id ?? null}
          onChange={setMine}
          options={choices.map((role) => [role._id, roleLabel(role.name, t)] as const)}
          error={tried && !chosen ? t("CrewHandNeed") : undefined}
        />
      )}
    </SettingsDialog>
  );
}
