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
import { answered, isOwnerRole, roleLabel, rolesIMayGive, type Me, type Role, type SideRead, type Usage } from "./teamFacts";
import { refusalKey } from "./teamRefusals";

type OrgId = Id<"organizations">;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TYPING_PAUSE_MS = 700;

function isFull(seats: SideRead<Usage>): boolean {
  const usage = answered(seats);
  if (!usage) return false;
  const room = roomOf(usage.memberCount, usage.maxUsers);
  return room === "full" || room === "over";
}

type Login = { email: string; firstName?: string; lastName?: string };

/** The login this address already has, looked up once the typing stops. One found for another address does not count. */
function useKnownLogin(orgId: OrgId, email: string): Login | null {
  const checkEmail = useAction(api.memberships.checkEmailExists);
  const [known, setKnown] = useState<Login | null>(null);
  useEffect(() => {
    if (!EMAIL.test(email)) return;
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const login = await checkEmail({ orgId, email });
        if (stale || !login.exists) return;
        setKnown({ email, firstName: login.firstName, lastName: login.lastName });
      } catch (error) {
        // Only a help while typing: the server looks the address up again when the person is added.
        console.error(error);
      }
    }, TYPING_PAUSE_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [orgId, email, checkEmail]);
  return known?.email === email ? known : null;
}

/** Our sentence for a failure. The server saves the account before its last steps, so an unknown failure proves nothing. */
function whyNotAdded(error: unknown) {
  const key = refusalKey(error);
  return key === "CrewRefNo" || key === "CrewRefUnsure" ? "CrewNewUnsure" : key;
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
  // Only what was typed. A name that nobody typed is the one of the login, and goes with its address.
  const [typed, setTyped] = useState<Login>({ email: "" });
  const [role, setRole] = useState<Id<"roles"> | null>(null);
  const [tried, setTried] = useState(false);
  const email = typed.email.trim();
  const login = useKnownLogin(orgId, email);
  const shown = { firstName: typed.firstName ?? login?.firstName ?? "", lastName: typed.lastName ?? login?.lastName ?? "" };
  const firstName = shown.firstName.trim();
  const lastName = shown.lastName.trim();
  const known = answered(roles);
  const hint = useRoleHint(me, roles);
  const mayGive = known && rolesIMayGive(me, known);
  const chosen = mayGive?.find((one) => one._id === role);
  const write = (field: "firstName" | "lastName") => (value: string) => {
    onTyping();
    setTyped((now) => ({ ...now, [field]: value }));
  };
  function writeEmail(value: string) {
    onTyping();
    // A name left empty may be filled in again for the new address.
    setTyped((now) => ({ email: value, firstName: now.firstName || undefined, lastName: now.lastName || undefined }));
  }
  async function save(): Promise<SaveAnswer> {
    setTried(true);
    if (!EMAIL.test(email) || !firstName || !lastName || !chosen) return false;
    await createAccount({ orgId, firstName, lastName, email, roleId: chosen._id });
    // Not the typed name: a login that exists keeps its own, and it may not have been looked up yet.
    return interpolate(t("CrewNewDone"), { name: inText(email) });
  }
  return (
    <SettingsDialog
      title={t("CrewNewTitle")}
      note={t("CrewNewNote")}
      ok={t("CrewNewOk")}
      onSave={save}
      onClose={onClose}
      sayRefusal={(error) => t(whyNotAdded(error))}
    >
      <TextField
        wide
        label={t("CrewNewEmail")}
        inputMode="email"
        value={typed.email}
        onChange={writeEmail}
        hint={login ? t("CrewNewKnown") : undefined}
        error={tried && !EMAIL.test(email) ? t("CrewNewEmailNeed") : undefined}
      />
      <TextField
        label={t("CrewNewFirst")}
        value={shown.firstName}
        onChange={write("firstName")}
        error={tried && !firstName ? t("CrewNewFirstNeed") : undefined}
      />
      <TextField
        label={t("CrewNewLast")}
        value={shown.lastName}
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
      {chosen && isOwnerRole(chosen) && <p className="font-bold text-(--show-amber-text) sm:col-span-full">{t("CrewRoleOwner")}</p>}
      {isFull(seats) && (
        <p role="status" className="font-bold text-(--show-amber-text) sm:col-span-full">
          {t("CrewNewFilled")}
        </p>
      )}
    </SettingsDialog>
  );
}
