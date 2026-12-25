"use client";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog } from "@/components/settings/SettingsDialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { refusalWord } from "./adsWords";

/** "Disconnect the ads?", with what stops, stays and is removed. */
export function DisconnectDialog({ orgId, onClose }: Readonly<{ orgId: Id<"organizations">; onClose: () => void }>) {
  const { t } = useLanguage();
  const disconnect = useMutation(api.ads.metaConnection.disconnect);
  async function save() {
    await disconnect({ orgId });
    return t("SetAdsDisconnected");
  }
  const effects = [
    [t("SetAdsStops"), t("SetAdsStopsWhat")],
    [t("SetAdsStays"), t("SetAdsStaysWhat")],
    [t("SetAdsRemoved"), t("SetAdsToken")],
  ] as const;
  return (
    <SettingsDialog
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
      onSave={save}
      onClose={onClose}
      sayRefusal={(error) => t(refusalWord(error, "SetAdsDisconnectUnknown"))}
    />
  );
}
