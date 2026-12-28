"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { ChoiceField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { isSystemOwnerRole } from "@/lib/permissions";
import {
  abilitiesMoved, answered, nameOf, roleLabel, roleOf, rolesIMayGive, type Me, type Person, type Role, type SideRead,
} from "./teamFacts";
import { refusalKey } from "./teamRefusals";
import { ChangedElsewhere, useAgreed } from "./useAgreed";

/** Names the roles that are missing from the choices, and why. Nothing for an owner, who may give any. */
export function useRoleHint(me: Me, roles: SideRead<Role[]>): string | undefined {
  const { t, locale } = useLanguage();
  const known = answered(roles) ?? [];
  const mine = rolesIMayGive(me, known);
  const others = known.filter((role) => !mine.includes(role)).map((role) => inText(roleLabel(role.name, t)));
  return others.length > 0 ? interpolate(t("CrewRoleHint"), { list: others.join(locale === "ar" ? "، " : ", ") }) : undefined;
}

/** The roles are read beside the page: says so while they are not there. */
export function RolesUnread({ roles }: Readonly<{ roles: SideRead<Role[]> }>) {
  const { t } = useLanguage();
  if (roles === "loading") return <p role="status" className="text-muted-foreground sm:col-span-full">{t("CrewRolesReading")}</p>;
  return roles === "failed" ? <p role="alert" className="font-bold sm:col-span-full">{t("CrewRolesFailed")}</p> : null;
}

/** What the chosen role changes for this person. */
function RoleEffect({ from, to }: Readonly<{ from: Role | undefined; to: Role }>) {
  const { t, locale } = useLanguage();
  if (isSystemOwnerRole(to)) return <p className="font-bold text-(--show-amber-text)">{t("CrewRoleOwner")}</p>;
  if (!from) return null;
  const { gains, loses } = abilitiesMoved(from, to);
  const list = (of: readonly string[]) => of.map((one) => t(one)).join(locale === "ar" ? "، " : ", ");
  if (gains.length + loses.length === 0) return <p>{t("CrewRoleSame")}</p>;
  return (
    <>
      {gains.length > 0 && <p>{interpolate(t("CrewRoleGains"), { list: list(gains) })}</p>}
      {loses.length > 0 && <p>{interpolate(t("CrewRoleLoses"), { list: list(loses) })}</p>}
    </>
  );
}

export function RoleDialog({ orgId, me, person, roles, over, onClose }: Readonly<{
  orgId: Id<"organizations">;
  me: Me;
  /** As it is now, not as it was when the dialog opened. */
  person: Person;
  roles: SideRead<Role[]>;
  over: boolean;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const updateRole = useMutation(api.memberships.updateRole);
  const [choice, setChoice] = useState<Id<"roles"> | null>(null);
  const [tried, setTried] = useState(false);
  const stored = useAgreed(person.roleId);
  const known = answered(roles);
  const hint = useRoleHint(me, roles);
  const mayGive = known && rolesIMayGive(me, known).filter((role) => role._id !== person.roleId);
  const chosen = mayGive?.find((role) => role._id === choice);
  const name = nameOf(person, t);

  async function save(): Promise<SaveAnswer> {
    // Once it is sent the choice becomes the role they have, and is no longer among the choices.
    setTried(!chosen);
    if (!chosen || !stored.stillAgreed()) return false;
    const crossed = await stored.send(chosen._id, () =>
      updateRole({ orgId, membershipId: person._id, newRoleId: chosen._id }),
    );
    const now = known?.find((role) => role._id === stored.current())?.name;
    return crossed
      ? interpolate(t("CrewAlsoChanged"), { now: now ? inText(roleLabel(now, t)) : t("CrewRoleDeleted") })
      : interpolate(t("CrewRoleSaved"), { name: inText(name), role: inText(roleLabel(chosen.name, t)) });
  }
  return (
    <SettingsDialog
      title={interpolate(t("CrewRoleTitle"), { name: inText(name) })}
      about={
        <span className="flex flex-wrap justify-between gap-x-4">
          <span className="text-muted-foreground">{t("CrewRoleNow")}</span> <bdi className="font-bold">{roleOf(person, t)}</bdi>
        </span>
      }
      note={t("CrewRoleTold")}
      ok={t("CrewRoleChange")}
      onSave={save}
      onClose={onClose}
      over={over}
      sayRefusal={(error) => t(refusalKey(error))}
    >
      <RolesUnread roles={roles} />
      {mayGive?.length === 0 && <p className="sm:col-span-full">{t("CrewRoleNoneLeft")} {hint}</p>}
      {mayGive && mayGive.length > 0 && (
        <ChoiceField
          wide
          label={t("CrewRoleNew")}
          hint={hint}
          value={chosen?._id ?? null}
          onChange={setChoice}
          options={mayGive.map((role) => [role._id, roleLabel(role.name, t)] as const)}
          error={tried && !chosen ? t("CrewRoleNeed") : undefined}
        />
      )}
      {chosen && (
        <div role="status" className="space-y-1 sm:col-span-full">
          <RoleEffect from={known?.find((role) => role._id === person.roleId)} to={chosen} />
        </div>
      )}
      {stored.changed && (
        <ChangedElsewhere stops={stored.stops}>
          {interpolate(t("CrewRoleElsewhere"), { now: inText(roleOf(person, t)) })}
        </ChangedElsewhere>
      )}
    </SettingsDialog>
  );
}
