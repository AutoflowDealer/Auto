"use client";

import { useAction, useMutation, useQuery } from "convex/react";
import { useRef, useState } from "react";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Hint, Warning } from "@/components/settings/EditParts";
import { TextField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { WEBSITE_DOMAIN_TARGET } from "@/convex/websiteConfig";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import type { SiteEdits } from "./useSite";

type Props = Readonly<{ orgId: Id<"organizations">; site: SiteEdits }>;

export function canManageAddress(site: SiteEdits, permitted: boolean) {
  return permitted && Boolean(site.site.domainConnectionReady || site.site.settings.ownedDomain);
}

export function OwnedAddress(props: Props) {
  const { t } = useLanguage();
  const permitted = usePermissions().hasPermission(PERMISSIONS.WEBSITE_DOMAIN_MANAGE);
  if (!canManageAddress(props.site, permitted)) return <Hint>{t("SiteOwnNote")}</Hint>;
  const { site, orgId } = props;
  const claim = site.site.settings.ownedDomain;
  return <Connection key={claim?.token ?? "new"} orgId={orgId} claim={claim}
    ready={site.site.domainConnectionReady} live={site.standing.live} setup={Boolean(site.site.settings.defaultSubdomain)} />;
}

type ConnectionProps = Readonly<{
  orgId: Id<"organizations">;
  claim?: { hostname: string; token: string; state: string };
  setup: boolean;
  ready: boolean;
  live: boolean;
}>;

export function DomainOnly({ orgId }: Pick<ConnectionProps, "orgId">) {
  const { t } = useLanguage();
  const info = useQuery(api.ownedDomains.connectionInfo, { orgId });
  if (!info) return <p role="status">{t("SiteOwnWait")}</p>;
  if (!info.ready && !info.claim) return <Hint>{t("SiteOwnNote")}</Hint>;
  return <Connection key={info.claim?.token ?? "new"} orgId={orgId} {...info} />;
}

function Connection({ orgId, ready, live, setup, claim }: ConnectionProps) {
  const { t } = useLanguage();
  const start = useMutation(api.ownedDomains.start);
  const manage = useAction(api.ownedDomains.manage);
  const [hostname, setHostname] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const sending = useRef(false);
  async function submit(remove: boolean) {
    if (sending.current) return;
    sending.current = true;
    setFailed(false);
    setBusy(true);
    try {
      if (claim) await manage({ orgId, token: claim.token, remove });
      else if (!remove) await start({ orgId, hostname });
      setConfirm(false);
    } catch {
      setFailed(true);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const state = claim?.state;
  const canCheck = ready && state !== "removing" && state !== "support";
  return (
    <section className={cn(panel, "space-y-3 px-[18px] py-[22px] @min-[640px]:p-8")} aria-busy={busy}>
      <h2 className="text-lg font-extrabold">{t("SiteOwnTitle")}</h2>
      <Hint>{t("SiteOwnIntro")}</Hint>
      {!claim && !setup && <Hint>{t("SiteOwnFirst")}</Hint>}
      {!claim && setup && (
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); void submit(false); }}>
          <TextField label={t("SiteOwnName")} value={hostname} onChange={setHostname} />
          <Hint><bdi>www.example.com</bdi></Hint>
          <button disabled={busy} className={mainButton} type="submit">{t("SiteOwnStart")}</button>
        </form>
      )}
      {claim && (
        <>
          <p dir="ltr" className="font-semibold [overflow-wrap:anywhere]">{claim.hostname}</p>
          <div role="status" className="space-y-3">
            {state === "full" && <Warning>{t("SiteOwnFull")}</Warning>}
            {state === "tls" && <Hint>{t("SiteOwnTls")}</Hint>}
            {state === "support" && <Warning>{t("SiteOwnHelp")}</Warning>}
            {state === "removing" && <Warning>{t("SiteOwnOff")}</Warning>}
            {state === "active" && <p>{live ? t("SiteOwnLive") : t("SiteOwnPending")}</p>}
          </div>
          {canCheck && (
            <div className="space-y-2">
              <p>{t("SiteOwnProof")}</p>
              <RecordLine type="TXT" name={"_autoflow." + claim.hostname} value={claim.token} />
              {(state === "dns" || state === "tls" || state === "active") && (
                <>
                  <p>{t("SiteOwnCname")}</p>
                  <RecordLine type="CNAME" name={claim.hostname} value={WEBSITE_DOMAIN_TARGET} />
                </>
              )}
            </div>
          )}
          {confirm && <Warning>{t("SiteOwnConfirm")}</Warning>}
          <div className="flex flex-wrap gap-3">
              {canCheck && !confirm && <button type="button" disabled={busy} className={mainButton}
                onClick={() => void submit(false)}>{t("SiteOwnCheck")}</button>}
              {confirm && <button type="button" disabled={busy} className={outlineButton}
                onClick={() => setConfirm(false)}>{t("SiteOwnKeep")}</button>}
              <button type="button" disabled={busy} className={outlineButton}
                onClick={() => confirm ? void submit(true) : setConfirm(true)}>{t("SiteOwnRemove")}</button>
          </div>
        </>
      )}
      {busy && <p role="status">{t("SiteOwnWait")}</p>}
      {failed && <p role="alert">{t("SiteOwnFailed")}</p>}
    </section>
  );
}

function RecordLine({ type, name, value }: Readonly<{ type: string; name: string; value: string }>) {
  return (
    <dl dir="ltr" className="grid gap-1 rounded-lg border p-3 font-mono text-sm [overflow-wrap:anywhere]">
      <dt className="font-bold">{type}</dt>
      <dd className="select-all">{name}</dd>
      <dd className="select-all">{value}</dd>
    </dl>
  );
}

export function RemoveAfterDowngrade({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const permitted = usePermissions().hasPermission(PERMISSIONS.WEBSITE_DOMAIN_MANAGE);
  const info = useQuery(api.ownedDomains.removalInfo, permitted ? { orgId } : "skip");
  const manage = useAction(api.ownedDomains.manage);
  const [confirmed, setConfirmed] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!info) return null;
  const { token, hostname } = info;
  async function remove() {
    if (confirmed !== token) return setConfirmed(token);
    setBusy(true);
    setFailed(false);
    try {
      await manage({ orgId, token, remove: true });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={cn(panel, "space-y-3 p-5")}>
      <bdi>{hostname}</bdi>
      {info.removing && <Warning>{t("SiteOwnOff")}</Warning>}
      {confirmed === token && (
        <>
          <Warning>{t("SiteOwnDisconnectOnly")}</Warning>
          <button className={outlineButton} disabled={busy} onClick={() => setConfirmed("")}>{t("SiteOwnKeep")}</button>
        </>
      )}
      <button className={outlineButton} disabled={busy} onClick={() => void remove()}>{t("SiteOwnRemove")}</button>
      {failed && <p role="alert">{t("SiteOwnFailed")}</p>}
    </section>
  );
}
