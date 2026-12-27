"use client";
import { useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { usePlatformName } from "@/components/social-inbox/AccountsCheck";
import type { Platform } from "@/components/social-inbox/conversation";
import { ChoiceField } from "@/components/tasks/TaskFields";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Account } from "./socialFacts";
import type { SocialServer } from "./useSocialServer";

/** What will happen, then Instagram's or Facebook's own page. */
export function ConnectDialog({ platform, unsaved, server, onClose }: Readonly<{
  platform: Platform;
  /** A text on this page is not saved, and leaving loses it. */
  unsaved: boolean;
  server: SocialServer;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const name = usePlatformName()(platform);
  async function go(): Promise<SaveAnswer> {
    globalThis.location.assign(await server.connectUrl(platform));
    return null;
  }
  return (
    <SettingsDialog
      title={interpolate(t("SetSocConnect"), { platform: name })}
      note={t(`SetSocConnectAsk_${platform}`)}
      ok={interpolate(t("SetSocConnectGo"), { platform: name })}
      onSave={go}
      onClose={onClose}
    >
      {unsaved && <p className="font-bold text-(--show-accent-text) sm:col-span-full">{t("SetSocConnectUnsaved")}</p>}
    </SettingsDialog>
  );
}

/** Asked every time, and says what stops and what stays (`disconnect` in both integrations). */
export function DisconnectDialog({ platform, stopsPosts, server, onDone, onClose }: Readonly<{
  platform: Platform;
  /** Automatic posting is on, and disconnecting this account switches it off. */
  stopsPosts: boolean;
  server: SocialServer;
  onDone?: () => void;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const name = usePlatformName()(platform);
  async function disconnect(): Promise<SaveAnswer> {
    await server.disconnect(platform);
    onDone?.();
    return interpolate(t("SetSocOffDone"), { platform: name });
  }
  return (
    <SettingsDialog
      title={interpolate(t("SetSocOffAsk"), { platform: name })}
      note={t("SetSocOffNote")}
      ok={t("SetSocOff")}
      onSave={disconnect}
      onClose={onClose}
    >
      {stopsPosts && <p className="font-bold sm:col-span-full">{t("SetSocOffPosts")}</p>}
      <p className="text-muted-foreground sm:col-span-full">{interpolate(t("SetSocOffAccess"), { platform: name })}</p>
    </SettingsDialog>
  );
}

/** Which of the pages Facebook gave is the showroom's. Never chosen for them, even when there is only one. */
export function PagesDialog({ pages, server, onClose }: Readonly<{
  pages: Account["pages"];
  server: SocialServer;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const [choice, setChoice] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  // One that is not offered any more is no choice.
  const page = pages.find((one) => one.id === choice);
  async function connect(): Promise<SaveAnswer> {
    setTried(true);
    if (!page) return false;
    await server.choosePage(page.id);
    return interpolate(t("SetSocPagesNow"), { name: inText(page.name) });
  }
  return (
    <SettingsDialog title={t("SetSocPagesChoose")} ok={t("SetSocPagesOk")} onSave={connect} onClose={onClose}>
      <ChoiceField
        wide
        label={t("SetSocPagesWhich")}
        value={page?.id ?? null}
        onChange={setChoice}
        options={pages.map((one) => [one.id, one.name] as const)}
        error={tried && !page ? t("SetSocPagesNeed") : undefined}
      />
    </SettingsDialog>
  );
}
