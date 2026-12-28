"use client";
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation } from "convex/react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageHead } from "@/components/page-kit/PageFrame";
import { CalmLine, StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useNow } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { inText } from "@/components/settings/settingsChange";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { interpolate } from "@/lib/i18n/interpolate";
import { PERMISSIONS as P } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { HandOverDialog, RemoveDialog } from "./LeaveDialogs";
import { Allowed, LeadSwitch, OpenWork } from "./MemberParts";
import { percent, RateDialog } from "./RateDialog";
import { RoleDialog } from "./RoleDialog";
import {
  emailLine, hasLostRole, nameOf, offersFor, roleOf, whyEnded, withRole,
  type Me, type MemberWindow, type Offers, type Person, type Role, type SideRead,
}from "./teamFacts";
import { BackToTeam, Face, TeamBones, TeamFrame, useLastUse } from "./TeamParts";
import { useCommissionMode, usePeople, useRoles } from "./useTeamReads";

type OrgId = Id<"organizations">;

/** One person of the team. `linkValue` is what stood in the address and may be anything. */
export function MemberPage({ linkValue }: Readonly<{ linkValue: string }>) {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const { membership } = usePermissions();
  if (!activeOrgId || !membership) return null;
  return (
    <TeamFrame
      key={`${activeOrgId}:${linkValue}`}
      narrow
      title={t("CrewTitle")}
      failed={t("CrewOneFailed")}
      back={<div className="mb-4"><BackToTeam orgId={activeOrgId} /></div>}
    >
      <OnePerson orgId={activeOrgId} me={membership} linkValue={linkValue} />
    </TeamFrame>
  );
}

function OnePerson({ orgId, me, linkValue }: Readonly<{ orgId: OrgId; me: Me; linkValue: string }>) {
  const { t } = useLanguage();
  const { people, whole } = usePeople(orgId);
  const roles = useRoles(orgId);
  const [opened, setOpened] = useState<MemberWindow | null>(null);
  const [ended, setEnded] = useState<ReturnType<typeof whyEnded>>(null);
  const found = people.find((person) => person._id === linkValue);
  // Kept for when they leave while this page, or a window on it, is open.
  const [held, setHeld] = useState(found);
  if (found && held !== found) setHeld(found);
  const last = found ?? held;
  if (!last) return whole ? <NotHere orgId={orgId} title={t("CrewUnknown")} note={t("CrewUnknownNote")} /> : <TeamBones rows={3} />;

  const person = withRole(last, roles);
  const offers = offersFor(me, person);
  const why = opened && whyEnded(opened, offers);
  // Closed for good: it must not come back by itself when the action is offered again.
  if (why) {
    setOpened(null);
    setEnded(why);
  }
  const open = (next: MemberWindow) => {
    setEnded(null);
    setOpened(next);
  };
  const gone = !found && whole;
  // The page itself says that they left. A window that waits for its answer still tells it, then closes.
  const window = { orgId, person, over: gone, onClose: () => setOpened(null) };
  return (
    <>
      {ended && !gone && (
        <p role="alert" className="font-bold text-(--show-accent-text)">
          {t(ended)}
        </p>
      )}
      {gone ? (
        <NotHere orgId={orgId} title={interpolate(t("CrewLeft"), { name: inText(nameOf(person, t)) })} note={t("CrewLeftNote")} />
      ) : (
        <Profile orgId={orgId} me={me} person={person} roles={roles} offers={offers} open={open} />
      )}
      {opened === "role" && <RoleDialog {...window} me={me} roles={roles} />}
      {opened === "rate" && <RateDialog {...window} />}
      {opened === "remove" && <RemoveDialog {...window} self={person.userId === me.userId} />}
      {opened === "handOver" && <HandOverDialog {...window} roles={roles} />}
    </>
  );
}

/** One answer for a wrong address and for someone of another dealership: which it was is nobody's to learn. */
function NotHere({ orgId, title, note }: Readonly<{ orgId: string; title: string; note: string }>) {
  const { t } = useLanguage();
  return (
    <>
      <PageHead title={title} note={note} />
      <Link href={`/${orgId}/team`} className={mainButton}>
        {t("CrewWholeTeam")}
      </Link>
    </>
  );
}

type ProfileProps = Readonly<{
  orgId: OrgId;
  me: Me;
  person: Person;
  roles: SideRead<Role[]>;
  offers: Offers;
  open: (window: MemberWindow) => void;
}>;

function Profile({ orgId, me, person, roles, offers, open }: ProfileProps) {
  const { t, locale } = useLanguage();
  const self = person.userId === me.userId;
  const lost = hasLostRole(person);
  const name = nameOf(person, t);
  const email = emailLine(person, t);
  const role = typeof roles === "string" ? roles : (roles.find((one) => one._id === person.roleId) ?? "failed");
  return (
    <>
      <div className="flex items-start gap-3.5 @min-[640px]:gap-5">
        <Face name={name} className="@min-[640px]:size-14 @min-[640px]:text-xl" />
        <div className="min-w-0 flex-1">
          <PageHead
            name={t("CrewTitle")}
            title={<bdi>{name}</bdi>}
            note={
              <>
                <bdi>{roleOf(person, t)}</bdi>
                {email && (
                  <>
                    {locale === "ar" ? "، " : ", "}
                    <bdi>{email}</bdi>
                  </>
                )}
              </>
            }
            action={
              <div className="flex flex-wrap gap-2.5 empty:hidden">
                {!self && <MessageButton orgId={orgId} person={person} />}
                {offers.remove === true && (
                  <Opens open={() => open("remove")} className="text-(--show-accent-text)">
                    {t("CrewRemove")}
                  </Opens>
                )}
              </div>
            }
          />
        </div>
      </div>
      {self && person.isSystemOwnerRole && <CalmLine>{t("CrewSelfOwner")}</CalmLine>}
      {self && !person.isSystemOwnerRole && <p className="font-bold">{t("CrewSelf")}</p>}
      {lost && (
        <StatusPanel id="member-now" sentence={t("CrewGoneTitle")} values={{ name }}>
          <p className="max-w-prose text-[1.0625rem]">{t("CrewGoneNote")}</p>
        </StatusPanel>
      )}
      {me.permissions.includes(P.VIEW_TASKS) && <OpenWork orgId={orgId} person={person} />}
      {offers.manage && <LeadSwitch orgId={orgId} person={person} />}
      {person.isSystemOwnerRole ? !self && <p>{t("CrewIsOwner")}</p> : !lost && <Allowed role={role} />}
      <Rows orgId={orgId} me={me} person={person} self={self} offers={offers} open={open} />
    </>
  );
}

/** A button that opens one of the page's windows. */
function Opens({ open, className, children }: Readonly<{ open: () => void; className?: string; children: ReactNode }>) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={open} className={cn(outlineButton, className)}>
      {children}
    </button>
  );
}

function Rows({ orgId, me, person, self, offers, open }: Omit<ProfileProps, "roles"> & Readonly<{ self: boolean }>) {
  const { t } = useLanguage();
  const lastUse = useLastUse(useNow())(person.lastSeenAt);
  return (
    <ClosedRows>
      {offers.role && (
        <ClosedRow title={t("CrewRole")} summary={<bdi>{roleOf(person, t)}</bdi>}>
          {offers.role === true ? <Opens open={() => open("role")}>{t("CrewRoleChange")}</Opens> : <p>{t(offers.role)}</p>}
        </ClosedRow>
      )}
      {(offers.manage || self) && (
        <ClosedRow title={t("CrewRate")} summary={person.commissionRate > 0 ? percent(person.commissionRate) : t("CrewRateNone")}>
          {me.permissions.includes(P.VIEW_COMMISSIONS) && <RateUse orgId={orgId} />}
          {offers.manage && <Opens open={() => open("rate")}>{t("CrewRateChange")}</Opens>}
        </ClosedRow>
      )}
      <ClosedRow title={t("CrewUse")} summary={<span className="inline-block first-letter:uppercase">{lastUse.when}</span>}>
        <p>{t("CrewUseNote")}</p>
      </ClosedRow>
      {offers.handOver && (
        <ClosedRow title={t("CrewHand")} summary={t("CrewHandShort")}>
          <p>{t("CrewHandAbout")}</p>
          <Opens open={() => open("handOver")}>{t("CrewHandOpen")}</Opens>
        </ClosedRow>
      )}
    </ClosedRows>
  );
}

/** Whether the dealership uses this rate at all. The server tells it only for `view:commissions`. */
function RateUse({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t } = useLanguage();
  const mode = useCommissionMode(orgId);
  return mode && <p>{t(mode === "AUTO_MEMBER" ? "CrewRateUse" : "CrewRateIdle")}</p>;
}

function MessageButton({ orgId, person }: Readonly<{ orgId: OrgId; person: Person }>) {
  const { t } = useLanguage();
  const router = useRouter();
  const openChat = useMutation(api.directMessages.getOrCreateDm);
  const busy = useRef(false);
  const [failed, setFailed] = useState(false);
  async function go() {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      const chat = await openChat({ orgId, otherUserId: person.userId });
      router.push(`/${orgId}/messages?chat=${chat}`);
    } catch (error) {
      console.error(error);
      setFailed(true);
    } finally {
      busy.current = false;
    }
  }
  return (
    <div>
      <button type="button" onClick={go} className={outlineButton}>
        {t("CrewMessage")}
      </button>
      {failed && (
        <p role="alert" className="mt-1.5 max-w-64 text-[0.9375rem] font-bold">
          {t("CrewMessageFailed")}
        </p>
      )}
    </div>
  );
}
