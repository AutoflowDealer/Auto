"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { PAGE_TITLE_ID, PageHead } from "@/components/page-kit/PageFrame";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import type { Id } from "@/convex/_generated/dataModel";
import { AdsHome } from "./AdsHome";
import { ListBones } from "@/components/settings/SettingsList";
import { AdsReadFailure, AdsUnavailable } from "./AdsUnavailable";
import { StepFrame } from "./StepFrame";
import { useConnection } from "./useConnection";
import { ConnectForm } from "./ConnectForm";
import { PickAccounts } from "./PickAccounts";

type Step = "home" | "connect" | "pick";

/** Unmounting the form clears its input when the pilot closes. */
function ConnectionStep(props: Readonly<{ orgId: Id<"organizations">; onBack: () => void; onConnected: () => void }>) {
  const { t } = useLanguage();
  const { available, retry } = useConnection(props.orgId, "availability");
  if (available) return <ConnectForm {...props} />;
  return (
    <StepFrame title={t("SetAdsConnect")} onBack={props.onBack}>
      <PageHead title={t("SetAdsConnect")} />
      {retry && <AdsReadFailure label={t("SetAdsFailed")} retry={retry} />}
      {available === false && <AdsUnavailable orgId={props.orgId} />}
      {!retry && available === undefined && <ListBones />}
    </StepFrame>
  );
}

/**
 * SCRUM-1171 S2: the owner connects the dealership's Meta ads with a pasted read-only token, picks the
 * ad accounts, and sees whether the connection works. The steps are not addresses of their own: a step
 * has nothing to link to, and the token's step must not come back from the browser's history.
 */
export function AdsSettings({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const [step, setStep] = useState<Step>("home");
  const moved = useRef(false);
  const goTo = useCallback((next: Step) => {
    moved.current = true;
    setStep(next);
  }, []);
  // What was pressed is gone with its step: the keyboard, and what is read aloud, go on from the new title.
  useEffect(() => {
    if (moved.current) document.getElementById(PAGE_TITLE_ID)?.focus();
  }, [step]);
  const home = useCallback(() => goTo("home"), [goTo]);

  if (step === "connect") return <ConnectionStep orgId={orgId} onBack={home} onConnected={() => goTo("pick")} />;
  if (step === "pick") return <PickAccounts orgId={orgId} onBack={home} onConnect={() => goTo("connect")} />;
  return (
    <SettingsFrame title={t("SetAdsTitle")} failed={t("SetAdsFailed")}>
      <AdsHome orgId={orgId} onConnect={() => goTo("connect")} onPick={() => goTo("pick")} />
    </SettingsFrame>
  );
}
