/** Recording an old settlement, and the decision of somebody else about it. */
import { useState } from "react";
import { useMutation } from "convex/react";
import { ChoiceField, control, Field, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import { interpolate } from "@/lib/i18n/interpolate";
import { Refusal } from "../page/DateField";
import { minorMoney } from "../page/minorMoney";
import type { Said } from "../page/said";
import { parseKnownCurrencyMinor } from "../setup/openingMoneyInput";
import { begin, edited, NOTHING_KEPT, repeatsLost, toldNow, type Kept, type LostKeys } from "./lateAnswer";
import { monthText, SevenParts } from "./ShareableProfit";
import { useSending } from "./useSending";
import type { Opening, Plan, SettlementReads } from "./useSettlementReads";

export type SettlementWindow = Readonly<{ kind: "settle"; opening: Opening } | { kind: "approve" | "refuse"; plan: Plan }>;
type Shared = Readonly<{ orgId: Id<"organizations">; said: Said; reads: SettlementReads; onClose: () => void }>;
type Typed = Readonly<{ amount: string; month: string; reference: string; usedUp: "YES" | "NO" | null }>;
type Draft = Kept & Typed;
/** What was typed under each opening. The owner of every money window keeps it, so that another window does not lose it. */
export type SettlementDrafts = Readonly<Record<string, Draft>>;
const NO_DRAFT: Draft = { ...NOTHING_KEPT, amount: "", month: "", reference: "", usedUp: null };
const LONGEST_REFERENCE = 200;

/** A typed month as its first day at midnight UTC. Not a number for any other text, which a browser without a month picker lets through. */
const monthOf = (typed: string): number => Date.parse(/^\d{4}-\d\d$/.test(typed) ? `${typed}-01T00:00:00.000Z` : "");
/** The month that is `later` months after the one a day is in. */
function monthAfter(day: number, later: number): number {
  const date = new Date(day);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + later, 1);
}

function Settle({ orgId, said, reads: { context, plans }, opening, draft, onDraft, command, lostKeys, onClose }: Shared & Readonly<{
  opening: Opening;
  draft: Draft;
  onDraft: (next: (typed: Draft) => Draft) => void;
  command: CommandIdentity;
  lostKeys: LostKeys;
}>) {
  const { t } = said;
  const prepare = useMutation(api.openingManagementSettlement.draftFromObservation);
  const [tried, setTried] = useState(false);
  const { refusal, send, hold } = useSending(t);
  const { currency, observationVersion } = opening;
  const { usedUp } = draft;
  const minor = parseKnownCurrencyMinor(draft.amount, currency);
  // The server refuses a month before the opening's own, and no later one.
  const earliest = monthAfter(opening.asOfDate, 0);
  const firstEffectiveMonth = monthOf(draft.month);
  // Also false for a text that is not a month.
  const takesMonth = firstEffectiveMonth >= earliest;
  // As the server keeps it, so that a space more or less is not another settlement.
  const supportingReference = draft.reference.trim();
  const proven = supportingReference !== "" && supportingReference.length <= LONGEST_REFERENCE;
  function change(part: Partial<Typed>) {
    hold(null);
    onDraft((typed) => edited(typed, part));
  }
  // With the old key the server repeats its first answer, also when that settlement was refused since. So a refusal starts a new command.
  const refused = plans.state === "ready" ? plans.data.filter(({ status }) => status === "REJECTED").map(({ _id }) => _id) : null;
  const intent = JSON.stringify([orgId, observationVersion, minor, firstEffectiveMonth, supportingReference, currency, refused]);
  function monthError(): string | undefined {
    if (takesMonth) return undefined;
    return Number.isNaN(firstEffectiveMonth) ? t("PartnersOldNeedMonth") : interpolate(t("PartnersOldMonthEarly"), { month: monthText(said, earliest) });
  }

  async function submit(): Promise<boolean> {
    setTried(true);
    hold(null);
    if (!minor || !takesMonth ||!proven || usedUp !== "YES") return false;
    if (context.state !== "ready" || plans.state !== "ready") return hold("PartnersOldCannotCheck");
    const now = context.data.postedOpening;
    if (now?.observationVersion !== observationVersion || now.currency !== currency) return hold("PartnersOldMoved");
    const idempotencyKey = command.for(intent);
    const answered = begin({ command, lostKeys, intent, key: idempotencyKey, told: toldNow(draft, command, intent), onDraft }, NO_DRAFT);
    if (!answered) return false;
    const outcome = answered(await send(
      () => prepare({
        orgId, expectedOpeningVersion: observationVersion, totalMinor: minor, firstEffectiveMonth, supportingReference,
        classificationAttestation: "CONSUMED_BEFORE_OPENING_NOT_PREPAID_NOT_CAPITAL", expectedCurrency: currency, idempotencyKey,
      }),
      "PartnersOldSent",
    ));
    return outcome === "done";
  }
  return (
    <WorkDialog title={t("PartnersOldAdd")} note={t("PartnersOldAddNote")} ok={t("PartnersOldSend")} onSubmit={submit} onClose={onClose}>
      <TextField
        inputMode="decimal"
        label={t("PartnersHowMuch")}
        error={tried && !minor ? t("PartnersNeedAmount") : undefined}
        value={draft.amount}
        onChange={(amount) => change({ amount })}
      />
      <Field label={t("PartnersOldFirst")} error={tried ? monthError() : undefined}>
        {(wired) => (
          <input
            {...wired}
            type="month"
            required
            min={new Date(earliest).toISOString().slice(0, 7)}
            // Seen only where the browser has no month picker.
            placeholder="2026-12"
            value={draft.month}
            onChange={(event) => change({ month: event.target.value })}
            className={control}
          />
        )}
      </Field>
      <TextField
        wide
        label={t("PartnersOldReference")}
        hint={t("PartnersOldReferenceHint")}
        value={draft.reference}
        onChange={(reference) => change({ reference })}
        error={tried && !proven ? t("PartnersOldNeedReference") : undefined}
      />
      <ChoiceField
        wide
        label={t("PartnersOldAttest")}
        value={usedUp}
        onChange={(answer) => change({ usedUp: answer })}
        options={[["YES", t("PartnersYes")], ["NO", t("PartnersNo")]] as const}
        error={usedUp === "NO" ? t("PartnersOldAttestNo") : tried && usedUp === null ? t("PartnersNeedAnswer") : undefined}
      />
      {minor !== null && minor > 0 && takesMonth && usedUp === "YES" && (
        <div className="space-y-2 sm:col-span-full">
          <p className="font-semibold">
            {interpolate(t("PartnersOldEffect"), {
              amount: minorMoney(said, { minor, currency }),
              month: monthText(said, firstEffectiveMonth),
              last: monthText(said, monthAfter(firstEffectiveMonth, 6)),
            })}
          </p>
          <p>{t("PartnersOldWhen")}</p>
        </div>
      )}
      <Refusal>{usedUp === "YES" && repeatsLost(draft, intent) ? t("PartnersLostAnswer") : null}</Refusal>
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

function Decide({ orgId, said, reads: { plans }, kind, plan, onClose }: Shared & Readonly<{ kind: "approve" | "refuse"; plan: Plan }>) {
  const { t } = said;
  const approve = useMutation(api.openingManagementSettlement.approve);
  const reject = useMutation(api.openingManagementSettlement.reject);
  const { refusal, send, hold } = useSending(t);
  const approves = kind === "approve";
  async function submit(): Promise<boolean> {
    if (plans.state !== "ready") return hold("PartnersOldCannotCheck");
    if (!plans.data.some(({ _id, status }) => _id === plan._id && status === "PENDING_APPROVAL")) return hold("PartnersOldDecided");
    const outcome = approves
      ? await send(() => approve({ orgId, planId: plan._id }), "PartnersOldYesDone")
      : await send(() => reject({ orgId, planId: plan._id }), "PartnersOldNoDone");
    // It names one settlement, which the server decides once, so it can be pressed again.
    return outcome === "lost" ? hold("PartnersLostAnswer") : outcome === "done";
  }
  return (
    <WorkDialog
      title={t(approves ? "PartnersOldYesTitle" : "PartnersOldNoTitle")}
      about={
        <>
          <p className="font-bold">{minorMoney(said, { minor: plan.totalMinor, currency: plan.currency })}</p>
          <p>{interpolate(t("PartnersOldProof"), { reference: `\u2068${plan.supportingReference}\u2069` })}</p>
        </>
      }
      note={t(approves ? "PartnersOldNote" : "PartnersOldNoNote")}
      ok={t(approves ? "PartnersOldYes" : "PartnersOldNo")}
      onSubmit={submit}
      onClose={onClose}
    >
      {approves && <div className="sm:col-span-full"><SevenParts plan={plan} said={said} /></div>}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

/** What was typed belongs to the opening it was typed under, so an answer about one never clears or sends another's. */
export function SettlementWindows({ opened, drafts, onDrafts, command, lostKeys, ...shared }: Shared & Readonly<{
  opened: SettlementWindow;
  drafts: SettlementDrafts;
  onDrafts: (next: (all: SettlementDrafts) => SettlementDrafts) => void;
  command: CommandIdentity;
  lostKeys: LostKeys;
}>) {
  if (opened.kind !== "settle") return <Decide key={opened.plan._id} {...shared} kind={opened.kind} plan={opened.plan} />;
  const version = opened.opening.observationVersion;
  return (
    <Settle
      key={version}
      {...shared}
      opening={opened.opening}
      draft={drafts[version] ?? NO_DRAFT}
      onDraft={(next) => onDrafts((all) => ({ ...all, [version]: next(all[version] ?? NO_DRAFT) }))}
      command={command}
      lostKeys={lostKeys}
    />
  );
}
