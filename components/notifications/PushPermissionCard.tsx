"use client";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { toast } from "@/components/ui/sonner";
import { usePushNotifications } from "@/hooks/usePushNotifications";
import { cn } from "@/lib/utils";
import { Toggle } from "./Toggle";

const isIphone = () => typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);

function CannotReach({ title, note }: { title: string; note?: string }) {
  return (
    <div>
      <p className="font-bold">{title}</p>
      {note && <p className="text-[0.9375rem] text-muted-foreground">{note}</p>}
    </div>
  );
}

/**
 * Whether this device receives notifications at all. What it receives is chosen by topic.
 * The browser asks its own question only after the person turned the switch on.
 */
export function PushPermissionCard({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const { state, on, busy, enable, disable, retry } = usePushNotifications(orgId);
  const devices = useQuery(api.pushSubscriptions.listMyDevices, { orgId });
  async function change(next: boolean) {
    try {
      await (next ? enable() : disable());
    } catch (error) {
      console.error(error);
      toast.error(t("WorkSaveFailed"));
    }
  }
  const checking = state === "checking" || (state === "granted" && on === undefined && !busy);
  const failed = state === "granted" && on === "failed";
  return (
    <div className="space-y-4">
      {checking && <div aria-hidden className={cn(skeletonBar, "h-12")} />}
      {state === "denied" && <CannotReach title={t("TellBlocked")} note={t("TellBlockedNote")} />}
      {state === "unsupported" && <CannotReach title={t("TellCannot")} note={isIphone() ? t("TellIphone") : undefined} />}
      {state === "no-vapid-key" && <CannotReach title={t("TellNotSetUp")} />}
      {failed && (
        <div role="alert">
          <CannotReach title={t("TellCheckFailed")} />
          <button type="button" disabled={busy} onClick={retry} className={cn(outlineButton, "mt-3")}>
            {t("WorkRetry")}
          </button>
        </div>
      )}
      {!checking && !failed && (state === "granted" || state === "default") && (
        <Toggle label={t("TellDevice")} note={t("TellDeviceNote")} on={state === "granted" && on === true} disabled={busy} onChange={change} />
      )}
      {/* Where nothing can be sent to a device, no device is called on. */}
      {state !== "no-vapid-key" && devices && devices.length > 0 && (
        <div>
          <p className="font-bold">{t("TellDevices")}</p>
          <ul className="text-[0.9375rem] text-muted-foreground">
            {devices.map((device) => (
              <li key={device._id} className="flex justify-between gap-4 [overflow-wrap:anywhere]">
                <bdi className="min-w-0">{device.deviceName || device.userAgent || t("TellDeviceNoName")}</bdi>
                <span className="shrink-0">{t(device.enabled ? "TellOn" : "TellOff")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
