"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { Toggle } from "@/components/notifications/Toggle";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, panel } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SectionHead } from "@/components/settings/SectionHead";
import { inText } from "@/components/settings/settingsChange";
import { EmptyList, ListBones } from "@/components/settings/SettingsList";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { listMoved, refusalWord, sharesName, useAdsWords } from "./adsWords";
import { problemText, SaveBar, StepFrame } from "./StepFrame";
import { AdsReadFailure } from "./AdsUnavailable";
import { useConnection, type Connection } from "./useConnection";

type Leave = Readonly<{ orgId: Id<"organizations">; onBack: () => void; onConnect: () => void }>;

/** Which of the accounts the token sees are the dealership's. */
export function PickAccounts(props: Leave) {
  const { t } = useLanguage();
  return (
    <StepFrame title={t("SetAdsPick")} onBack={props.onBack}>
      <Choices {...props} />
    </StepFrame>
  );
}

function Choices({ orgId, onBack, onConnect }: Leave) {
  const { t } = useLanguage();
  const { connection, retry } = useConnection(orgId);
  // Set when the server refused because the list had changed: the form starts over from the list as it is now.
  const [again, setAgain] = useState<{ round: number; picked: ReadonlySet<string> }>();
  const working = typeof connection === "object" && connection.status === "healthy" ? connection : null;
  // It dropped, or another window disconnected it: the ads page says what happened and what to do.
  const gone = connection !== undefined && !working;
  useEffect(() => {
    if (gone) onBack();
  }, [gone, onBack]);
  return (
    <>
      {/* Asked for only once the read has answered with something to pick. */}
      <PageHead title={t("SetAdsPick")} note={working && working.pendingAccounts.length > 0 && t("SetAdsPickNote")} />
      {retry && <AdsReadFailure label={t("SetAdsFailed")} retry={retry} />}
      {!retry && !working && <ListBones />}
      {working?.pendingAccounts.length === 0 && (
        <EmptyList title={t("SetAdsNoneSeen")} note={t("SetAdsNoneSeenNote")}>
          <button type="button" onClick={onConnect} className={mainButton}>
            {t("SetAdsAgain")}
          </button>
        </EmptyList>
      )}
      {working && working.pendingAccounts.length > 0 && (
        <PickForm
          key={again?.round ?? 0}
          orgId={orgId}
          connection={working}
          picked={again?.picked}
          onMoved={(picked) => setAgain({ round: (again?.round ?? 0) + 1, picked })}
          onSaved={onBack}
        />
      )}
    </>
  );
}

/**
 * The list stays as it was read, together with its `generation`, while the owner picks from it: nothing
 * changes under the hand. If the connection changed meanwhile the server refuses the save, and `onMoved`
 * opens this again on the new list.
 */
function PickForm({ orgId, connection, picked, onMoved, onSaved }: Readonly<{
  orgId: Id<"organizations">;
  connection: Connection;
  /** What was picked before the list changed. */
  picked?: ReadonlySet<string>;
  onMoved: (picked: ReadonlySet<string>) => void;
  onSaved: () => void;
}>) {
  const { t } = useLanguage();
  const words = useAdsWords();
  const selectAccounts = useMutation(api.ads.metaConnection.selectAccounts);
  const id = useId();
  const [{ generation, pendingAccounts: list, accounts }] = useState(connection);
  const inUse = accounts.filter(({ reasonCode }) => reasonCode !== "deselected");
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => {
    const before = picked ?? new Set(inUse.map(({ accountId }) => accountId));
    return new Set(list.map(({ accountId }) => accountId).filter((accountId) => before.has(accountId)));
  });
  const leaving = inUse.filter((account) => !list.some(({ accountId }) => accountId === account.accountId));
  const here = useRef(true);
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(picked ? t("SetAdsPickMoved") : null);
  const reason = useRef<HTMLParagraphElement>(null);
  // Starting over took the pressed button away: the keyboard goes on from the reason.
  useEffect(() => {
    if (picked) reason.current?.focus();
  }, [picked]);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  function toggle(accountId: string, on: boolean) {
    const next = new Set(chosen);
    if (on) next.add(accountId);
    else next.delete(accountId);
    setChosen(next);
    setProblem(null);
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (running.current) return;
    if (chosen.size === 0) {
      setProblem(t("SetAdsPickOne"));
      return;
    }
    running.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await selectAccounts({ orgId, generation, accountIds: [...chosen] });
      toast.success(t("SetAdsPickSaved"));
      // Someone who went back meanwhile stays where they are.
      if (here.current) onSaved();
    } catch (error) {
      if (!here.current) return;
      if (listMoved(error)) onMoved(chosen);
      else setProblem(t(refusalWord(error, "SetAdsUnknown")));
    } finally {
      running.current = false;
      if (here.current) setBusy(false);
    }
  }
  return (
    <form noValidate onSubmit={save}>
      <SectionHead id={id} title={t("SetAdsWhich")} />
      {leaving.length > 0 && (
        <div className={cn(panel, "mb-3 px-[18px] py-3.5")}>
          <p>{t("SetAdsPickGone")}</p>
          <ul className="font-bold [overflow-wrap:anywhere]">
            {leaving.map(({ accountId, name }) => (
              <li key={accountId}>
                <bdi>{name}</bdi>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div role="group" aria-labelledby={id} aria-describedby={problem ? `${id}-problem` : undefined} className="[overflow-wrap:anywhere]">
        {list.map((account) => (
          <div key={account.accountId} className="border-b py-3">
            <Toggle
              label={inText(account.name)}
              note={
                sharesName(account, list)
                  ? `${words.currency(account.currency)} · ${interpolate(t("SetAdsNumber"), { id: inText(account.accountId) })}`
                  : words.currency(account.currency)
              }
              on={chosen.has(account.accountId)}
              disabled={busy}
              onChange={(on) => toggle(account.accountId, on)}
            />
          </div>
        ))}
      </div>
      {problem && (
        <p ref={reason} id={`${id}-problem`} role="alert" tabIndex={-1} className={cn(problemText, "mt-3")}>
          {problem}
        </p>
      )}
      <SaveBar note={t("SetAdsPickKeeps")} ok={busy ? t("WorkSaving") : t("SetAdsPickSave")} busy={busy} />
    </form>
  );
}
