"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { PAGE_TITLE_ID } from "@/components/page-kit/PageFrame";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import type { Id } from "@/convex/_generated/dataModel";
import { AdsHome } from "./AdsHome";
import { ConnectForm } from "./ConnectForm";
import { PickAccounts } from "./PickAccounts";

type Step = "home" | "connect" | "pick";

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
  const connect = useCallback(() => goTo("connect"), [goTo]);
  const pick = useCallback(() => goTo("pick"), [goTo]);

  if (step === "connect") return <ConnectForm orgId={orgId} onBack={home} onConnected={pick} />;
  if (step === "pick") return <PickAccounts orgId={orgId} onBack={home} onConnect={connect} />;
  return (
    <SettingsFrame title={t("SetAdsTitle")} failed={t("SetAdsFailed")}>
      <AdsHome orgId={orgId} onConnect={connect} onPick={pick} />
    </SettingsFrame>
  );
}
