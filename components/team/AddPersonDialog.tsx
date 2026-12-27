"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useAction } from "convex/react";
import { mainButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { peopleInWords, roomOf } from "@/components/settings/plan/planFacts";
import { ChoiceField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { RolesUnread, useRoleHint } from "./RoleDialog";
import { answered, roleLabel, rolesIMayGive, type Me, type Role, type SideRead, type Usage } from "./teamFacts";
import { refusalKey } from "./teamRefusals";

type OrgId = Id<"organizations">;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TYPING_PAUSE_MS = 700;

export function isFull(seats: SideRead<Usage>): boolean {
  const usage = answered(seats);
  if (!usage) return false;
  const room = roomOf(usage.memberCount, usage.maxUsers);
  return room === "full" || room === "over";
}

/** The login this address already has, looked up once the typing stops. An answer for an older address is thrown away. */
function useKnownLogin(orgId: OrgId, email: string, onFound: (login: { firstName?: string; lastName?: string }) => void) {
  const checkEmail = useAction(api.memberships.checkEmailExists);
  const [known, setKnown] = useState<string | null>(null);
  useEffect(() => {
    if (!EMAIL.test(email)) return;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const login = await checkEmail({ orgId, email });
        if (stale || !login.exists) return;
        setKnown(email);
        onFound(login);
      } catch (error) {
        // Only a help while typing: the server looks the address up again when the person is added.
        console.error(error);
      }
    }, TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
    // `onFound` only sets state; a new one on every render must not start the wait again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, email, checkEmail]);
  return known !== null && known === email;
}

type Props = Readonly<{
  orgId: OrgId;
  me: Me;
  roles: SideRead<Role[]>;
  seats: SideRead<Usage>;
  onClose: () => void;
}>;

/** Said before any field. Once something is typed the form stays, and the server decides. */
export function AddPersonDialog(props: Props) {
  const [typing, setTyping] = useState(false);
  if (isFull(props.seats) && !typing) return <NoRoom {...props} />;
  return <AddForm {...props} onTyping={() => setTyping(true)} />;
}

function NoRoom({ orgId, me, seats, onClose }: Props) {
  const { t, locale } = useLanguage();
  const usage = answered(seats);
  return (
    <WorkDialog
      title={t("CrewNewFull")}
      about={usage && interpolate(t("CrewFull"), { people: peopleInWords({ t, locale }, usage.maxUsers) }).replace(/[[\]]/g, "")}
      note={t(me.isSystemOwnerRole ? "CrewFullOwner" : "CrewFullAsk")}
      onClose={onClose}
    >
      {me.isSystemOwnerRole && (
        <Link href={`/${orgId}/settings/billing`} className={mainButton}>
          {t("CrewBigger")}
        </Link>
      )}
    </WorkDialog>
  );
}

function AddForm({ orgId, me, roles, seats, onClose, onTyping }: Props & Readonly<{ onTyping: () => void }>) {
  const { t } = useLanguage();
  const createAccount = useAction(api.memberships.createAccount);
  const [typed, setTyped] = useState({ email: "", firstName: "", lastName: "" });
  const [role, setRole] = useState<Id<"roles"> | null>(null);
  const [tried, setTried] = useState(false);
  const email = typed.email.trim();
  const firstName = typed.firstName.trim();
  const lastName = typed.lastName.trim();
  const known = answered(roles);
  const hint = useRoleHint(me, roles);
  const mayGive = known && rolesIMayGive(me, known);
  const chosen = mayGive?.find((one) => one._id === role);
  // A name already typed is never replaced.
  const hasLogin = useKnownLogin(orgId, email, (login) =>
    setTyped((now) => ({ ...now, firstName: now.firstName || login.firstName || "", lastName: now.lastName || login.lastName || "" })),
  );
  const write = (field: keyof typeof typed) => (value: string) => {
    onTyping();
    setTyped((now) => ({ ...now, [field]: value }));
  };
  async function save(): Promise<SaveAnswer> {
    setTried(true);
    if (!EMAIL.test(email) || !firstName || !lastName || !chosen) return false;
    await createAccount({ orgId, firstName, lastName, email, roleId: chosen._id });
    // A login that exists keeps the name it has, which may not be the typed one.
    return interpolate(t("CrewNewDone"), { name: inText(hasLogin ? email : `${firstName} ${lastName}`) });
  }
  return (
    <SettingsDialog
      title={t("CrewNewTitle")}
      note={t("CrewNewNote")}
      ok={t("CrewNewOk")}
      onSave={save}
      onClose={onClose}
      sayRefusal={(error) => t(refusalKey(error))}
    >
      <TextField
        wide
        label={t("CrewNewEmail")}
        inputMode="email"
        value={typed.email}
        onChange={write("email")}
        hint={hasLogin ? t("CrewNewKnown") : undefined}
        error={tried && !EMAIL.test(email) ? t("CrewNewEmailNeed") : undefined}
      />
      <TextField
        label={t("CrewNewFirst")}
        value={typed.firstName}
        onChange={write("firstName")}
        error={tried && !firstName ? t("CrewNewFirstNeed") : undefined}
      />
      <TextField
        label={t("CrewNewLast")}
        value={typed.lastName}
        onChange={write("lastName")}
        error={tried && !lastName ? t("CrewNewLastNeed") : undefined}
      />
      <RolesUnread roles={roles} />
      {mayGive?.length === 0 && <p className="sm:col-span-full">{t("CrewRoleNoneLeft")} {hint}</p>}
      {mayGive && mayGive.length > 0 && (
        <ChoiceField
          wide
          label={t("CrewRole")}
          hint={hint}
          value={chosen?._id ?? null}
          onChange={(id) => {
            onTyping();
            setRole(id);
          }}
          options={mayGive.map((one) => [one._id, roleLabel(one.name, t)] as const)}
          error={tried && !chosen ? t("CrewRoleNeed") : undefined}
        />
      )}
      {chosen?.isSystemOwnerRole && <p className="font-bold text-(--show-amber-text) sm:col-span-full">{t("CrewRoleOwner")}</p>}
      {isFull(seats) && (
        <p role="status" className="font-bold text-(--show-amber-text) sm:col-span-full">
          {t("CrewNewFilled")}
        </p>
      )}
    </SettingsDialog>
  );
}
