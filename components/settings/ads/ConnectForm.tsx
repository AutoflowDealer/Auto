"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useAction, useConvex } from "convex/react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageHead } from "@/components/page-kit/PageFrame";
import { withValues } from "@/components/page-kit/StatusPanel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { refusalWord } from "./adsWords";
import { problemText, SaveBar, StepFrame } from "./StepFrame";

/**
 * Where the owner pastes the Meta token. It lives in the input alone: never in React state, a name the
 * browser could send, a message or a log. The input is emptied after every answer of the server and on
 * the way out. The server checks the token and decides.
 */
export function ConnectForm({ orgId, onBack, onConnected }: Readonly<{
  orgId: Id<"organizations">;
  onBack: () => void;
  onConnected: () => void;
}>) {
  const { t } = useLanguage();
  const connect = useAction(api.ads.metaConnection.connect);
  const convex = useConvex();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const here = useRef(true);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);
  // A new object for each problem, so that the keyboard returns to the field also when it is the same one again.
  const [problem, setProblem] = useState<{ words: string } | null>(null);

  useEffect(() => {
    const input = field.current;
    const empty = () => {
      if (input) input.value = "";
    };
    here.current = true;
    // A browser may keep the whole page, field included, to come back to.
    window.addEventListener("pagehide", empty);
    return () => {
      here.current = false;
      window.removeEventListener("pagehide", empty);
      empty();
    };
  }, []);
  useEffect(() => {
    if (problem) field.current?.focus();
  }, [problem]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const input = field.current;
    if (!input || running.current) return;
    const token = input.value.trim();
    if (!token) {
      setProblem({ words: t("SetAdsNoToken") });
      return;
    }
    // With our server out of reach, the client keeps a call, token included, and sends it on reconnect, even
    // after this form is gone. So it is not handed over. The limit: the flag stays true while the client is
    // refreshing sign-in, so a drop in that moment can still leave the request queued.
    if (!convex.connectionState().isWebSocketConnected) {
      input.value = "";
      setProblem({ words: t("SetAdsNoServer") });
      return;
    }
    running.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await connect({ orgId, token });
      // Someone who went back meanwhile stays where they are.
      if (here.current) onConnected();
    } catch (error) {
      // Not logged: a failure may carry what was sent.
      setRefused(true);
      setProblem({ words: t(refusalWord(error, "SetAdsUnknown")) });
    } finally {
      input.value = "";
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <StepFrame title={t("SetAdsConnect")} onBack={onBack}>
      <PageHead title={t("SetAdsConnect")} note={t("SetAdsConnectNote")} />
      <form noValidate onSubmit={submit} className="space-y-6">
        {!refused && (
          <section aria-labelledby={`${id}-where`}>
            <SectionHead id={`${id}-where`} title={t("SetAdsWhere")} />
            <TokenSteps />
          </section>
        )}
        <div>
          <label htmlFor={id} className="mb-1.5 block font-bold">
            {t("SetAdsPaste")}
          </label>
          <input
            ref={field}
            id={id}
            type="password"
            autoComplete="new-password"
            spellCheck={false}
            dir="ltr"
            required
            readOnly={busy}
            aria-invalid={problem !== null}
            aria-describedby={cn(problem && `${id}-problem`, `${id}-hint`)}
            className="min-h-12 w-full min-w-0 rounded-xl border border-input bg-(--show-page) px-3.5 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-(--show-accent-text) aria-invalid:border-(--show-accent-text) dark:[color-scheme:dark]"
          />
          {problem && (
            <p id={`${id}-problem`} role="alert" className={cn(problemText, "mt-1 text-[0.9375rem]")}>
              {problem.words}
            </p>
          )}
          <p id={`${id}-hint`} className="mt-1 text-[0.9375rem] text-muted-foreground">
            {t("SetAdsPasteHint")}
          </p>
        </div>
        {refused && (
          <ClosedRows>
            <ClosedRow title={t("SetAdsWhere")} summary={t("SetAdsSixSteps")}>
              <TokenSteps />
            </ClosedRow>
          </ClosedRows>
        )}
        <SaveBar note={t("SetAdsCheckNote")} ok={busy ? t("SetAdsChecking") : t("SetAdsCheck")} busy={busy} />
        <p role="status" className="sr-only">
          {busy && t("SetAdsChecking")}
        </p>
      </form>
    </StepFrame>
  );
}

/** The order follows Meta's guide: https://developers.facebook.com/docs/marketing-api/system-users/install-apps-and-generate-tokens */
function TokenSteps() {
  const { t } = useLanguage();
  const steps = [
    [t("SetAdsStep1"), t("SetAdsStep1Note")],
    [t("SetAdsStep2"), t("SetAdsStep2Note")],
    [t("SetAdsStep3"), t("SetAdsStep3Note")],
    [t("SetAdsStep4"), t("SetAdsStep4Note")],
    [t("SetAdsStep5"), t("SetAdsStep5Note")],
    [t("SetAdsStep6"), t("SetAdsStep6Note")],
  ] as const;
  return (
    <ol className="grid gap-3.5">
      {steps.map(([step, note], index) => (
        <li key={step} className="grid grid-cols-[2.125rem_minmax(0,1fr)] gap-3">
          <span aria-hidden className="grid size-[2.125rem] place-items-center rounded-full bg-(--show-panel) font-extrabold">
            {index + 1}
          </span>
          <div>
            <p className="font-bold">{step}</p>
            <p className="text-[0.9375rem] text-muted-foreground">{withValues(note, { permission: "ads_read" })}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
