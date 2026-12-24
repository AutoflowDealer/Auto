"use client";
import { useId, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { ChevronDown } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage } from "@/lib/errors";
import { CATEGORY_ICONS } from "@/lib/notifications/icons";
import type { NotificationCategory } from "@/lib/notifications/types";
import { cn } from "@/lib/utils";
import { ABOUT } from "./NotificationsFeed";
import { PushPermissionCard } from "./PushPermissionCard";
import { Toggle } from "./Toggle";

type OrgId = Id<"organizations">;
type Preference = FunctionReturnType<typeof api.notificationPreferences.getMyPreferences>[number];

/** Runs a change and says when it was not saved. */
function useSaved() {
  const { t } = useLanguage();
  return async (change: () => Promise<unknown>, said?: string): Promise<boolean> => {
    try {
      await change();
    } catch (error) {
      toast.error(getCodedErrorMessage(error, t) ?? t("WorkSaveFailed"));
      return false;
    }
    if (said) toast.success(t(said));
    return true;
  };
}

function PhoneDialog({ stored, onClose }: { stored: string; onClose: () => void }) {
  const { t } = useLanguage();
  const saved = useSaved();
  const updateProfile = useMutation(api.users.updateMyNotificationProfile);
  const [phone, setPhone] = useState(stored);
  return (
    <WorkDialog
      title={t("TellPhoneTitle")}
      note={t("TellPhoneNote")}
      ok={t("TellSave")}
      onSubmit={() => saved(() => updateProfile({ whatsappPhone: phone.trim() }), "TellSaidPhone")}
      onClose={onClose}
    >
      <TextField wide optional label={t("TellPhone")} value={phone} onChange={setPhone} />
    </WorkDialog>
  );
}

function Phone() {
  const { t } = useLanguage();
  const me = useQuery(api.users.getMe, {});
  const [editing, setEditing] = useState(false);
  if (me === undefined) return <div aria-hidden className={cn(skeletonBar, "h-12")} />;
  const stored = me?.whatsappPhone ?? "";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="font-bold">{t("TellPhone")}</p>
        <p className="text-[0.9375rem] text-muted-foreground">{stored ? <bdi dir="ltr">{stored}</bdi> : t("TellPhoneNone")}</p>
      </div>
      <button type="button" aria-haspopup="dialog" onClick={() => setEditing(true)} className={outlineButton}>
        {t(stored ? "TellPhoneChange" : "TellPhoneAdd")}
      </button>
      {editing && <PhoneDialog stored={stored} onClose={() => setEditing(false)} />}
    </div>
  );
}

const WAYS = [
  ["emailEnabled", "TellEmail"],
  ["whatsappEnabled", "TellWhatsapp"],
  ["pushEnabled", "TellPush"],
] as const;

function Topic({ orgId, preference }: { orgId: OrgId; preference: Preference }) {
  const { t } = useLanguage();
  const saved = useSaved();
  const setPreference = useMutation(api.notificationPreferences.setPreference);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const id = useId();
  const { category, emailEnabled, whatsappEnabled, pushEnabled } = preference;
  const about = category as NotificationCategory;
  const Icon = CATEGORY_ICONS[about];
  const chosen = WAYS.filter(([way]) => preference[way]).map(([, name]) => t(name));
  async function change(way: (typeof WAYS)[number][0], on: boolean) {
    // The three are stored together, so the next change waits for this one.
    setBusy(true);
    await saved(() => setPreference({ orgId, category, emailEnabled, whatsappEnabled, pushEnabled, [way]: on }));
    setBusy(false);
  }
  return (
    <li className="border-b">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="group flex min-h-11 w-full items-center gap-3 rounded-lg py-3 text-start focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
      >
        <Icon aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block font-bold group-hover:underline">{t(ABOUT[about])}</span>
          <span className="block text-sm text-muted-foreground">
            {chosen.length > 0 ? chosen.join(t("TalkComma")) : t("TellOnlyHere")}
          </span>
        </span>
        <ChevronDown
          aria-hidden
          className={cn("size-5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-180")}
        />
      </button>
      <div id={id} hidden={!open} className="space-y-1 pb-4 ps-8">
        {WAYS.map(([way, name]) => (
          <Toggle key={way} label={t(name)} on={preference[way]} disabled={busy} onChange={(on) => change(way, on)} />
        ))}
      </div>
    </li>
  );
}

/** Where notifications reach this person outside AutoFlow. Inside it they always arrive. */
export function ReachSettings({ orgId }: Readonly<{ orgId: OrgId }>) {
  const { t } = useLanguage();
  const preferences = useQuery(api.notificationPreferences.getMyPreferences, { orgId });
  const id = useId();
  return (
    <div className="max-w-[760px] space-y-7">
      <div className={cn(panel, "space-y-5 px-[18px] py-[22px] @min-[640px]:p-8")}>
        <PushPermissionCard orgId={orgId} />
        <div className="border-t pt-5">
          <Phone />
        </div>
      </div>
      <section aria-labelledby={id}>
        <h2 id={id} className="border-b pb-2 text-lg font-extrabold">
          {t("TellWhich")}
        </h2>
        {preferences === undefined ? (
          <p role="status" className="py-4 text-muted-foreground">
            {t("Loading")}
          </p>
        ) : (
          <ul>
            {preferences.map((preference) => (
              <Topic key={preference.category} orgId={orgId} preference={preference} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
