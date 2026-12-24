"use client";
import type { ReactNode } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { RowActions, SettingsRow } from "@/components/settings/SettingsList";
import { inText, useDirectChange } from "@/components/settings/settingsChange";
import { interpolate } from "@/lib/i18n/interpolate";
import { isMapLink, type Branch } from "./branchRecord";

/** One branch. Opening it shows how to reach it, and what can be done with it when the plan allows. */
export function BranchRow({ branch, canChange, onEdit, onClose, onReopen }: Readonly<{
  branch: Branch;
  canChange: boolean;
  onEdit: () => void;
  /** Opens the question. */
  onClose: () => void;
  onReopen: () => Promise<unknown>;
}>) {
  const { t } = useLanguage();
  const { address, phone, isActive } = branch;
  const otherPhones = branch.additionalPhones ?? [];
  const missing = t("SetBranchNotWritten");
  return (
    <SettingsRow
      name={branch.name}
      note={address && (isMapLink(address) ? t("SetBranchOnMap") : <bdi>{address}</bdi>)}
      status={isActive ? { tone: "good", text: t("SetBranchOpen") } : { tone: "quiet", text: t("SetBranchClosed") }}
    >
      {!isActive && <p className="text-muted-foreground">{t("SetBranchClosedNow")}</p>}
      <dl className="grid gap-x-4 gap-y-1.5 [overflow-wrap:anywhere] @min-[420px]:grid-cols-[9rem_minmax(0,1fr)]">
        {/* Decided by the id: without a manager the server sends an English word as the name. */}
        <Fact name={t("SetBranchManager")}>{branch.managerId ? <bdi>{branch.managerName}</bdi> : t("SetBranchNoManager")}</Fact>
        <Fact name={t("SetBranchPhone")}>{phone ? <bdi dir="ltr">{phone}</bdi> : missing}</Fact>
        {otherPhones.length > 0 && (
          <Fact name={t("SetBranchPhones")}>
            {otherPhones.map((one, index) => (
              <span key={index} className="block">
                <bdi dir="ltr">{one}</bdi>
              </span>
            ))}
          </Fact>
        )}
        <Fact name={t("SetBranchAddress")}>{address ? <Address address={address} /> : missing}</Fact>
      </dl>
      {canChange && (
        <RowActions>
          <button type="button" onClick={onEdit} className={outlineButton}>
            {t("SetBranchEdit")}
          </button>
          <CloseOrOpenButton branch={branch} onClose={onClose} onReopen={onReopen} />
        </RowActions>
      )}
    </SettingsRow>
  );
}

function Fact({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
  return (
    <div className="@min-[420px]:contents">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="min-w-0 font-semibold">{children}</dd>
    </div>
  );
}

function Address({ address }: Readonly<{ address: string }>) {
  const { t } = useLanguage();
  if (!isMapLink(address)) return <bdi>{address}</bdi>;
  return (
    <a
      href={address}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-11 items-center rounded-lg underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
    >
      {t("SetBranchOnMap")}
    </a>
  );
}

/** One button whose word changes, so the keyboard stays on it. Closing asks first; opening again takes nothing away. */
function CloseOrOpenButton({ branch, onClose, onReopen }: Readonly<{
  branch: Branch;
  onClose: () => void;
  onReopen: () => Promise<unknown>;
}>) {
  const { t } = useLanguage();
  const { busy, run } = useDirectChange();
  const press = () => (branch.isActive ? onClose() : void run(onReopen, interpolate(t("SetBranchReopened"), { name: inText(branch.name) })));
  const word = t(branch.isActive ? "SetBranchClose" : "SetBranchReopen");
  return (
    // Not `disabled` while it saves: that would drop the keyboard.
    <button type="button" aria-disabled={busy} onClick={press} className={outlineButton}>
      {busy ? t("WorkSaving") : word}
    </button>
  );
}
