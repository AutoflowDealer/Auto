"use client";
import { useId, type ReactNode } from "react";
import { Toggle } from "@/components/notifications/Toggle";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { inText, useDirectChange } from "@/components/settings/settingsChange";
import { usePlatformName } from "@/components/social-inbox/AccountsCheck";
import { toast } from "@/components/ui/sonner";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { REPLIES_ID } from "./Replies";
import type { Account, ByKind, Leads } from "./socialFacts";
import type { ReadyGroup, SmartGroup } from "./useReplies";
import type { SocialServer } from "./useSocialServer";

/** One platform: its name, the account that is connected, and what is under it. */
export function PlatformSection({ title, name, children }: Readonly<{ title: string; name?: string; children: ReactNode }>) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <h2 id={id} className="text-[1.3125rem] font-extrabold">
          {title}
        </h2>
        {name && <bdi className="min-w-0 text-muted-foreground [overflow-wrap:anywhere]">{name}</bdi>}
      </div>
      {children}
    </section>
  );
}

/** A few switches about one thing. */
export function Switches({ title, note, children }: Readonly<{ title?: string; note?: string; children: ReactNode }>) {
  return (
    <div className="mt-4">
      {title && <h3 className="text-[1.0625rem] font-extrabold">{title}</h3>}
      {note && <p className="mb-2 text-[0.9375rem] text-muted-foreground">{note}</p>}
      <div className="divide-y border-y [&>*]:py-3">{children}</div>
    </div>
  );
}

function LeadSwitches({ account, server }: Readonly<{ account: Account; server: SocialServer }>) {
  const { t } = useLanguage();
  const { busy, run } = useDirectChange();
  const { leads, platform } = account;
  const flip = (change: Partial<Leads>) => void run(() => server.leads(platform, { ...leads, ...change }), t("SetSocSaved"));
  return (
    <Switches title={t("SetSocLeads")}>
      <Toggle
        label={t("SetSocLeadComments")}
        note={t("SetSocLeadCommentsNote")}
        on={leads.comments}
        busy={busy}
        onChange={(comments) => flip({ comments })}
      />
      <Toggle label={t("SetSocLeadDms")} note={t("SetSocLeadDmsNote")} on={leads.dms} busy={busy} onChange={(dms) => flip({ dms })} />
      {leads.dms && (
        <Toggle
          label={t("SetSocLeadNumber")}
          note={t("SetSocLeadNumberNote")}
          on={leads.onlyWithNumber}
          busy={busy}
          onChange={(onlyWithNumber) => flip({ onlyWithNumber })}
        />
      )}
    </Switches>
  );
}

function ReplySwitches({ account, smart, ready }: Readonly<{ account: Account; smart: SmartGroup; ready: ReadyGroup }>) {
  const { t } = useLanguage();
  const { platform } = account;
  const smartOn = smart.stored[platform];
  function flipReady(kind: keyof ByKind, on: boolean) {
    // The server refuses it too, in its own words.
    if (on && account.ready.messages.length === 0) toast.error(t("SetSocReadyNone"));
    else void ready.flip(kind, on);
  }
  return (
    <>
      <Switches title={t("SetSocSmart")} note={t("SetSocSmartNote")}>
        <Toggle
          label={t("SetSocSmartDms")}
          note={t(`SetSocSmartDmsNote_${platform}`)}
          on={smartOn.dms}
          busy={smart.busy}
          onChange={(on) => void smart.flip(platform, "dms", on)}
        />
        <Toggle
          label={t("SetSocSmartComments")}
          note={t(`SetSocSmartCommentsNote_${smart.stored.visibility}`)}
          on={smartOn.comments}
          busy={smart.busy}
          onChange={(on) => void smart.flip(platform, "comments", on)}
        />
      </Switches>
      <Switches title={t("SetSocReady")} note={t("SetSocReadyNote")}>
        <Toggle label={t("SetSocReadyDms")} on={account.ready.dms} busy={ready.busy} onChange={(on) => flipReady("dms", on)} />
        <Toggle
          label={t("SetSocReadyComments")}
          note={t("SetSocReadyCommentsNote")}
          on={account.ready.comments}
          busy={ready.busy}
          onChange={(on) => flipReady("comments", on)}
        />
      </Switches>
    </>
  );
}

/** Facebook agreed, but the account is only connected once one of its pages is chosen. */
function PagesPanel({ account, onChoose }: Readonly<{ account: Account; onChoose: () => void }>) {
  const { t } = useLanguage();
  return (
    <div className={cn(panel, "mt-3 px-[18px] py-[22px]")}>
      <h3 className="text-[1.0625rem] font-extrabold">{t("SetSocPagesHead")}</h3>
      <p>{t("SetSocPagesNote")}</p>
      {account.connected && account.name && <p>{interpolate(t("SetSocPagesOther"), { name: inText(account.name) })}</p>}
      <button type="button" onClick={onChoose} className={cn(mainButton, "mt-4")}>
        {t("SetSocPagesChoose")}
      </button>
    </div>
  );
}

/** One account: what it does on its own, or the way to connect it. */
export function AccountSection({ account, server, smart, ready, onAsk }: Readonly<{
  account: Account;
  server: SocialServer;
  smart: SmartGroup;
  ready: ReadyGroup;
  onAsk: (what: "connect" | "disconnect" | "pages") => void;
}>) {
  const { t } = useLanguage();
  const title = usePlatformName()(account.platform);
  const connect = interpolate(t("SetSocConnect"), { platform: title });
  const pages = account.pages.length > 0 && <PagesPanel account={account} onChoose={() => onAsk("pages")} />;
  if (!account.connected)
    return (
      <PlatformSection title={title} name={t("SetSocNotConnected")}>
        {pages || <p>{t("SetSocConnectNote")}</p>}
        <button type="button" onClick={() => onAsk("connect")} className={cn(outlineButton, "mt-3")}>
          {connect}
        </button>
      </PlatformSection>
    );
  return (
    <PlatformSection title={title} name={account.name || t("SetSocConnected")}>
      {pages}
      <LeadSwitches account={account} server={server} />
      <ReplySwitches account={account} smart={smart} ready={ready} />
      <div className="mt-4 flex flex-wrap gap-2.5">
        <a href={`#${REPLIES_ID}`} className={outlineButton}>
          {t("SetSocWhatSaid")}
        </a>
        <button type="button" onClick={() => onAsk("disconnect")} className={outlineButton}>
          {t("SetSocOff")}
        </button>
      </div>
    </PlatformSection>
  );
}
