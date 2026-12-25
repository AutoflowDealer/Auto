"use client";
import { useQuery } from "convex/react";
import { useRef, useState } from "react";
import Link from "next/link";
import { CarShape } from "@/components/page-kit/CarShape";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useNow } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SaveBar } from "@/components/settings/SaveBar";
import { EmptyList } from "@/components/settings/SettingsList";
import { useRefusalWords } from "@/components/settings/settingsChange";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { JoinDialog, LeaveDialog, useJoinTerms } from "./NetworkDialogs";
import { NetworkForm, useNetworkFields, useSaveProfile, type SaveProfile } from "./NetworkForm";
import { roomOf, type Profile } from "./networkFacts";
import { NetworkNow, NetworkPreview } from "./NetworkNow";

type OrgId = Id<"organizations">;

/** Nothing is shown to write in, or to press, before the stored profile arrived. */
export function NetworkView({ orgId }: Readonly<{ orgId: OrgId }>) {
  const profile = useQuery(api.marketplaceDealers.getMyProfile, { orgId });
  if (profile === undefined) return <NetworkBones />;
  return profile?.isOptedIn ? <Joined orgId={orgId} profile={profile} /> : <NotJoined orgId={orgId} profile={profile} />;
}

function NotJoined({ orgId, profile }: Readonly<{ orgId: OrgId; profile: Profile | null }>) {
  const { t } = useLanguage();
  const now = useNow();
  const [joining, setJoining] = useState(false);
  const room = profile && roomOf(profile, now);
  const terms = useJoinTerms(room);
  return (
    <>
      <PageHead title={t("DoorMarketplace")} />
      <EmptyList
        picture={<CarShape shape="hatch" tone="outline" className="w-32" />}
        title={t("NetworkOffTitle")}
        note={[t("NetworkOffNote"), terms].filter(Boolean).join(" ")}
      >
        <button type="button" onClick={() => setJoining(true)} className={mainButton}>
          {t(profile ? "NetworkJoinAgain" : "NetworkJoin")}
        </button>
        {profile && (
          <Link href={`/${orgId}/marketplace/requests`} className={outlineButton}>
            {t("NetworkOpenRequests")}
          </Link>
        )}
      </EmptyList>
      {joining && <JoinDialog orgId={orgId} profile={profile} room={room} onClose={() => setJoining(false)} />}
    </>
  );
}

function Joined({ orgId, profile }: Readonly<{ orgId: OrgId; profile: Profile }>) {
  const { t } = useLanguage();
  const room = roomOf(profile, useNow());
  const orgSettings = useQuery(api.orgSettings.get, { orgId });
  const orgs = useQuery(api.organizations.listMine, {});
  const name = orgSettings === undefined ? undefined : (orgSettings?.dealershipName ?? orgs?.find((org) => org?._id === orgId)?.name);
  const [leaving, setLeaving] = useState(false);
  const saveProfile = useSaveProfile(orgId);
  return (
    <>
      <PageHead
        title={t("DoorMarketplace")}
        note={t("NetworkNote")}
        action={
          <Link href={`/${orgId}/marketplace/requests`} className={outlineButton}>
            {t("NetworkOpenRequests")}
          </Link>
        }
      />
      <NetworkNow orgId={orgId} room={room} />
      <NetworkPreview name={name} profile={profile} />
      <ProfileForm saveProfile={saveProfile} profile={profile} />
      <ClosedRows>
        <ClosedRow title={t("NetworkLeave")} summary={t("NetworkLeaveShort")}>
          <p className="text-pretty">
            {t("NetworkLeaveNote")} {room.kind === "free" && t("NetworkLeaveDays")}
          </p>
          <button type="button" onClick={() => setLeaving(true)} className={cn(outlineButton, "text-(--show-accent-text)")}>
            {t("NetworkLeave")}
          </button>
        </ClosedRow>
      </ClosedRows>
      {leaving && <LeaveDialog saveProfile={saveProfile} profile={profile} room={room} onClose={() => setLeaving(false)} />}
    </>
  );
}

/**
 * `updateProfile` replaces the whole profile. So a save sends the newest stored one with the owner's
 * changes in it, and waits while a field he changed was also changed somewhere else.
 */
function ProfileForm({ saveProfile, profile }: Readonly<{ saveProfile: SaveProfile; profile: Profile }>) {
  const { t } = useLanguage();
  const edits = useNetworkFields(profile);
  const refusalWords = useRefusalWords();
  const sending = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);

  async function save() {
    if (sending.current || !edits.dirty) return;
    if (edits.clashes.length > 0 || edits.tooMany) {
      setRefused(null);
      const clash = edits.clashes.length > 0;
      form.current?.querySelector<HTMLElement>(clash ? "[data-clashes]" : "[aria-invalid=true]")?.focus();
      return;
    }
    sending.current = true;
    setBusy(true);
    setRefused(null);
    edits.sending();
    try {
      await saveProfile(edits.values, profile.isOptedIn);
      edits.settle();
      toast.success(t("NetworkSaved"));
    } catch (error) {
      edits.refused();
      setRefused(refusalWords(error));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <form
      ref={form}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <NetworkForm profile={profile} edits={edits} busy={busy} />
      <SaveBar note={t(edits.dirty ? "NetworkUnsaved" : "NetworkUnchanged")} refused={refused}>
        <button
          type="submit"
          // Not `disabled`: the keyboard would lose its place when the last change is saved.
          aria-disabled={busy || !edits.dirty}
          className={cn(mainButton, "aria-disabled:cursor-default aria-disabled:opacity-60")}
        >
          {t(busy ? "WorkSaving" : "NetworkSave")}
        </button>
      </SaveBar>
    </form>
  );
}

export function NetworkBones() {
  const { t } = useLanguage();
  return (
    <>
      <PageHead title={t("DoorMarketplace")} />
      <p role="status" className="sr-only">
        {t("NetworkLoading")}
      </p>
      <div aria-hidden className="space-y-6">
        <div className={cn(panel, "h-14")} />
        {[0, 1, 2].map((field) => (
          <div key={field} className="space-y-2.5">
            <div className={cn(skeletonBar, "h-5 w-2/5")} />
            <div className={cn(panel, "h-24")} />
          </div>
        ))}
      </div>
    </>
  );
}
