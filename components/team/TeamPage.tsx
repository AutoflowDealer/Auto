"use client";
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS as P } from "@/lib/permissions";
import { AddPersonDialog } from "./AddPersonDialog";
import { RolesView } from "./RolesView";
import { hasUnnamedRole, withRole, type Me } from "./teamFacts";
import { TeamList } from "./TeamList";
import { TeamNow } from "./TeamNow";
import { TeamBones, TeamFrame } from "./TeamParts";
import { usePeople, useRoles, useSeats } from "./useTeamReads";

export function TeamPage() {
  const { activeOrgId } = useOrg();
  const { membership } = usePermissions();
  const tab = useSearchParams().get("tab");
  if (!activeOrgId || !membership) return null;
  if (tab === "roles" && membership.isSystemOwnerRole) return <RolesView orgId={activeOrgId} />;
  return <Team key={activeOrgId} orgId={activeOrgId} me={membership} />;
}

type Shared = Readonly<{ orgId: Id<"organizations">; me: Me; manage: boolean; onAdd: () => void }>;

/** The window for adding someone is kept outside the list, so a failed list does not empty it. */
function Team({ orgId, me }: Pick<Shared, "orgId" | "me">) {
  const { t } = useLanguage();
  const [adding, setAdding] = useState(false);
  const manage = me.permissions.includes(P.MANAGE_USERS);
  // Closed for good: it must not come back by itself when adding is allowed again.
  if (adding && !manage) setAdding(false);
  return (
    <>
      <TeamFrame title={t("CrewTitle")} failed={t("CrewFailed")}>
        <Everyone orgId={orgId} me={me} manage={manage} onAdd={() => setAdding(true)} />
      </TeamFrame>
      {adding && manage && <Adding orgId={orgId} me={me} onClose={() => setAdding(false)} />}
    </>
  );
}

function Adding(props: Omit<Shared, "manage" | "onAdd"> & Readonly<{ onClose: () => void }>) {
  return <AddPersonDialog {...props} roles={useRoles(props.orgId)} seats={useSeats(props.orgId)} />;
}

function Everyone({ orgId, me, manage, onAdd }: Shared) {
  const { t, locale } = useLanguage();
  const said = { t, locale };
  const { people: listed, whole } = usePeople(orgId);
  // Only the roles list can tell a deleted role from one that is called so.
  const roles = useRoles(orgId, listed.some(hasUnnamedRole));
  const people = listed.map((person) => withRole(person, roles));
  // The warm panel then has the page's one main button: to add the first person.
  const panelLeads = whole && people.length === 1;
  return (
    <>
      <PageHead
        title={t("CrewTitle")}
        note={t("CrewNote")}
        action={
          <div className="flex flex-wrap gap-2.5 empty:hidden">
            {manage && (
              <button type="button" aria-haspopup="dialog" onClick={onAdd} className={panelLeads ? outlineButton : mainButton}>
                {t("CrewAdd")}
              </button>
            )}
            {me.isSystemOwnerRole && (
              <Link href={`/${orgId}/team?tab=roles`} className={outlineButton}>
                {t("CrewRoles")}
              </Link>
            )}
          </div>
        }
      />
      {people.length === 0 && !whole ? (
        <TeamBones />
      ) : (
        <>
          {whole && <TeamNow me={me} manage={manage} people={people} said={said} onAdd={onAdd} />}
          <TeamList orgId={orgId} me={me} people={people} whole={whole} said={said} />
        </>
      )}
      <p className="max-w-prose text-[0.9375rem] text-muted-foreground">{t(manage ? "CrewPhoneInvites" : "CrewViewOnly")}</p>
    </>
  );
}
