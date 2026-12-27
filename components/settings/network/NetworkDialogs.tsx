"use client";
import { useRef, useState } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Hint } from "@/components/settings/EditParts";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import type { Id } from "@/convex/_generated/dataModel";
import { NetworkForm, useNetworkFields, useSaveProfile, type SaveProfile } from "./NetworkForm";
import { storedFields, type Profile, type Room } from "./networkFacts";

/** The page's words about the free days, for a dealer who is not listed. */
export function useJoinTerms(room: Room | null): string | null {
  const { t, locale } = useLanguage();
  if (room === null) return t("NetworkFirstDays");
  if (room.kind === "free") return counted({ t, locale }, "NetworkDaysRun", room.daysLeft);
  return room.kind === "over" ? t("NetworkDaysGone") : null;
}

/** Joining is a decision of its own: only this button lists the dealer, and starts his free days. */
export function JoinDialog({ orgId, profile, room, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** Null when the dealer never joined. */
  profile: Profile | null;
  room: Room | null;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const saveProfile = useSaveProfile(orgId);
  const edits = useNetworkFields(profile);
  const terms = useJoinTerms(room);
  // Joining makes the profile, and the words must not change under the press.
  const [firstTime] = useState(profile === null);
  const sending = useRef(false);
  const [busy, setBusy] = useState(false);

  async function join(): Promise<SaveAnswer> {
    if (sending.current || edits.tooMany || edits.clashes.length > 0) return false;
    sending.current = true;
    setBusy(true);
    try {
      await saveProfile(edits.values, true);
      return t("NetworkJoined");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }
  return (
    <SettingsDialog
      title={t("NetworkJoin")}
      note={t("NetworkJoinNote")}
      ok={t(firstTime ? "NetworkJoinFree" : "NetworkJoinAgain")}
      onSave={join}
      onClose={onClose}
    >
      <NetworkForm profile={profile} edits={edits} busy={busy} />
      {!firstTime && terms && !busy && <Hint className="sm:col-span-full">{terms}</Hint>}
    </SettingsDialog>
  );
}

/** The areas, makes and number go back as they are stored, not as somebody was writing them. */
export function LeaveDialog({ saveProfile, profile, room, onClose }: Readonly<{
  /** The same one the form saves with, so that the two cannot cross. */
  saveProfile: SaveProfile;
  profile: Profile;
  room: Room;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  async function leave(): Promise<SaveAnswer> {
    await saveProfile(storedFields(profile), false);
    return t("NetworkLeft");
  }
  return (
    <SettingsDialog
      title={t("NetworkLeaveTitle")}
      note={`${t("NetworkLeaveNote")}${room.kind === "free" ? ` ${t("NetworkLeaveDays")}` : ""}`}
      ok={t("NetworkLeaveOk")}
      onSave={leave}
      onClose={onClose}
    />
  );
}
