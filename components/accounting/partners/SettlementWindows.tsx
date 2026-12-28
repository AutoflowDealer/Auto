/** Recording an old settlement, and the decision of somebody else about it. */
import { useState } from "react";
import { useMutation } from "convex/react";
import { ChoiceField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCommandIdentity, type CommandIdentity } from "@/hooks/useCommandIdentity";
import { interpolate } from "@/lib/i18n/interpolate";
import { Refusal } from "../page/DateField";
import { MinorAmount } from "../page/MoneyLine";
import { minorMoney } from "../page/minorMoney";
import { todayKey, type Said } from "../page/said";
import { parseKnownCurrencyMinor } from "../setup/openingMoneyInput";
import { monthText } from "./ShareableProfit";
import { useSending } from "./useSending";
import type { Opening, Plan, SettlementReads } from "./useSettlementReads";

export type SettlementWindow = Readonly<{ kind: "settle"; opening: Opening } | { kind: "approve" | "refuse"; plan: Plan }>;
type Shared = Readonly<{ orgId: Id<"organizations">; said: Said; reads: SettlementReads; onClose: () => void }>;
type Draft = Readonly<{ amount: string; month: string; reference: string; usedUp: "YES" | "NO" | null }>;
const NO_DRAFT: Draft = { amount: "", month: "", reference: "", usedUp: null };
const LONGEST_REFERENCE = 200;

/** Every month from the opening's own, which is the earliest the server takes, to a year from now. */
function monthsFrom(opening: Opening, said: Said): (readonly [string, string])[] {
  const start = new Date(opening.asOfDate);
  const end = new Date(todayKey(said.today));
  const count = (end.getUTCFullYear() - start.getUTCFullYear()) * 12 + end.getUTCMonth() - start.getUTCMonth() + 13;
  return Array.from({ length: Math.max(count, 1) }, (_, index) => {
    const month = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + index, 1);
    return [String(month), monthText(said, month)] as const;
  });
}

function Settle({ orgId, said, reads: { context }, opening, draft, onDraft, command, onClose }: Shared & Readonly<{
  opening: Opening;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  command: CommandIdentity;
}>) {
  const { t } = said;
  const prepare = useMutation(api.openingManagementSettlement.draftFromObservation);
  const [tried, setTried] = useState(false);
  const { refusal, send, hold } = useSending(t);
  const { currency, observationVersion } = opening;
  const { usedUp, reference: supportingReference } = draft;
  const minor = parseKnownCurrencyMinor(draft.amount, currency);
  const months = monthsFrom(opening, said);
  const month = months.find(([value]) => value === draft.month);
  const proven = supportingReference.trim() !== "" && supportingReference.length <= LONGEST_REFERENCE;
  const change = (part: Partial<Draft>) => onDraft({ ...draft, ...part });

  async function submit(): Promise<boolean> {
    setTried(true);
    hold(null);
    if (!minor || !month || !proven || usedUp !== "YES") return false;
    if (context.state !== "ready") return hold("PartnersOldCannotCheck");
    const now = context.data.postedOpening;
    if (now?.observationVersion !== observationVersion || now.currency !== currency) return hold("PartnersOldMoved");
    const firstEffectiveMonth = Number(month[0]);
    const intent = JSON.stringify([orgId, observationVersion, minor, firstEffectiveMonth, supportingReference, currency]);
    const idempotencyKey = command.for(intent);
    const outcome = await send(
      () => prepare({
        orgId, expectedOpeningVersion: observationVersion, totalMinor: minor, firstEffectiveMonth, supportingReference,
        classificationAttestation: "CONSUMED_BEFORE_OPENING_NOT_PREPAID_NOT_CAPITAL", expectedCurrency: currency, idempotencyKey,
      }),
      "PartnersOldSent",
    );
    if (outcome === "lost") return hold("PartnersLostAnswer");
    if (outcome === "refused") return false;
    command.retire(intent);
    onDraft(NO_DRAFT);
    return true;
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
      <SelectField
        label={t("PartnersOldFirst")}
        value={draft.month}
        onChange={(value) => change({ month: value })}
        options={[["", t("PartnersOldChooseMonth")], ...months]}
        error={tried && !month ? t("PartnersOldNeedMonth") : undefined}
      />
      <TextField
        wide
        label={t("PartnersOldReference")}
        hint={t("PartnersOldReferenceHint")}
        value={supportingReference}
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
      {minor !== null && minor > 0 && month && usedUp === "YES" && (
        <p className="font-semibold sm:col-span-full">
          {interpolate(t("PartnersOldEffect"), { amount: minorMoney(said, { minor, currency }), month: month[1] })}
        </p>
      )}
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
      {approves && (
        <ul className="sm:col-span-full">
          {plan.installments.map(({ sequence, effectiveMonth, amountMinor }) => (
            <li key={sequence} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t py-1.5 first:border-t-0">
              <span>{interpolate(t("PartnersOldPart"), { number: sequence, month: monthText(said, effectiveMonth) })}</span>{" "}
              <span className="ms-auto text-end font-bold"><MinorAmount amount={{ minor: amountMinor, currency: plan.currency }} said={said} /></span>
            </li>
          ))}
        </ul>
      )}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

/** What was typed belongs to the opening it was typed under, so an answer about one never clears or sends another's. */
export function SettlementWindows({ opened, ...shared }: Omit<Shared, "onClose"> & Readonly<{ opened: SettlementWindow | null; onClose: (window: SettlementWindow) => void }>) {
  const [drafts, setDrafts] = useState<Readonly<Record<string, Draft>>>({});
  const command = useCommandIdentity();
  if (!opened) return null;
  const onClose = () => shared.onClose(opened);
  if (opened.kind !== "settle") return <Decide key={opened.plan._id} {...shared} kind={opened.kind} plan={opened.plan} onClose={onClose} />;
  const version = opened.opening.observationVersion;
  return (
    <Settle
      key={version}
      {...shared}
      opening={opened.opening}
      draft={drafts[version] ?? NO_DRAFT}
      onDraft={(draft) => setDrafts((all) => ({ ...all, [version]: draft }))}
      command={command}
      onClose={onClose}
    />
  );
}
