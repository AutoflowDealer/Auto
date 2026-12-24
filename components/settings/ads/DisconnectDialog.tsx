"use client";
import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { refusalWord } from "./adsWords";
import { problemText } from "./StepFrame";

/**
 * "Disconnect the ads?", with what stops, stays and is removed. It stands on <WorkDialog> and not on
 * <SettingsDialog>, which shows the server's own sentence for a refusal.
 */
export function DisconnectDialog({ orgId, onClose }: Readonly<{ orgId: Id<"organizations">; onClose: () => void }>) {
  const { t } = useLanguage();
  const disconnect = useMutation(api.ads.metaConnection.disconnect);
  const [refused, setRefused] = useState<string | null>(null);
  const reason = useRef<HTMLParagraphElement>(null);
  // Saving switched the buttons off, and the keyboard with them: it goes on from the reason.
  useEffect(() => {
    if (refused) reason.current?.focus();
  }, [refused]);
  async function submit(): Promise<boolean> {
    setRefused(null);
    try {
      await disconnect({ orgId });
      toast.success(t("SetAdsDisconnected"));
      return true;
    } catch (error) {
      setRefused(t(refusalWord(error, "SetAdsDisconnectUnknown")));
      return false;
    }
  }
  const effects = [
    [t("SetAdsStops"), t("SetAdsStopsWhat")],
    [t("SetAdsStays"), t("SetAdsStaysWhat")],
    [t("SetAdsRemoved"), t("SetAdsToken")],
  ] as const;
  return (
    <WorkDialog
      title={t("SetAdsDisconnectAsk")}
      about={
        <dl className="divide-y">
          {effects.map(([name, what]) => (
            <div key={name} className="flex flex-wrap justify-between gap-x-5 py-2">
              <dt className="text-muted-foreground">{name}</dt>
              <dd className="font-bold">{what}</dd>
            </div>
          ))}
        </dl>
      }
      note={t("SetAdsDisconnectNote")}
      ok={t("SetAdsDisconnectOk")}
      onSubmit={submit}
      onClose={onClose}
    >
      {refused && (
        <p ref={reason} role="alert" tabIndex={-1} className={cn(problemText, "sm:col-span-full")}>
          {refused}
        </p>
      )}
    </WorkDialog>
  );
}
