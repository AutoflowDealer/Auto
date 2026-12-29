import { VehicleIntakeReview } from "@/components/vehicles/VehicleIntakeReview";
import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { CASH_BALANCE_REASON_MAX } from "@/components/applications/cockpit/cashBalanceApprovalView";
import { DepositReceiptBankPicker, useDepositReceiptBankOptions } from "@/components/deposits/DepositReceiptBankPicker";
import { PaymentMethodSelect, type PaymentMethod } from "@/components/payments/PaymentMethodSelect";
import { NoteField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import {
  ApprovalOwnershipChooser,
  buildOwnershipDecision,
  needsOwnershipDecision,
} from "@/components/vehicles/ApprovalOwnershipChooser";
import { cn } from "@/lib/utils";
import { decidesKind, keepsReason, withoutFigures, type Decision, type Request } from "./approvalItems";
import { AskedBy, RequestFacts, type Page } from "./RequestParts";
import { plain, wordsOf } from "./requestWords";
import { useRest } from "./useApprovalReads";
import type { Decisions } from "./useDecisions";

/** The request as the list says it now, or why it cannot be answered: it left, or it cannot be seen for the moment. */
export type Live = { item: Request } | { item?: undefined; why: "gone" | "unseen" };

/** What stands in the way, in the dialog that asked. */
const Refusal = ({ children }: { children: string | null }) => (
  <p role="alert" className={cn("font-bold text-(--show-accent-text) sm:col-span-full", !children && "sr-only")}>
    {children}
  </p>
);

const FieldError = ({ children }: { children: string }) => (
  <p role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">
    {children}
  </p>
);

/**
 * The second step of every answer: the request, what the answer does, and only what the answer needs.
 * `opened` says which request it is about. What the dialog shows and allows follows `live`; only an
 * answer that was already sent stays as it was sent, until the server says what became of it.
 */
export function DecisionDialog({ page, opened, live, status, decisions, onClose }: Readonly<{
  page: Page;
  opened: Request;
  live: Live;
  status: Decision;
  decisions: Decisions;
  onClose: () => void;
}>) {
  const { orgId, say } = page;
  const { t } = say;
  const { kind } = opened;
  const yes = status === "APPROVED";
  const sent = decisions.sentFor(opened);
  const held = sent?.unknown === true;
  // What was sent stays in view only for someone who still decides such requests.
  const kept = decidesKind(page.can, kind) ? sent : undefined;
  // Without the live request only its names are left: its figures may no longer be true, or not for this person.
  const seen = live.item ?? kept?.item;
  const item = seen ?? withoutFigures(opened);
  const read = useRest(orgId, opened, kept !== undefined);
  const words = wordsOf(say, item, read);
  const draft = decisions.draftOf(opened, status);
  const change = (next: Partial<typeof draft>) => decisions.setDraft(opened, status, next);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  const receiving = yes && kind === "DEPOSIT";
  const { required, options } = useDepositReceiptBankOptions(
    receiving ? orgId : undefined,
    receiving ? draft.method : undefined,
    opened.currency ?? say.currency,
  );
  const bankKnown = !required || (options?.banks.some(({ _id }) => _id === draft.bank) ?? false);

  // Whether a new car's owner has to be named is known only from the whole request.
  const edit = yes && item.requestType === "CREATE" && read.state === "ready" ? read.data.edit : undefined;
  const asksOwner = edit !== undefined && needsOwnershipDecision(edit.payload);
  const bankOptions = useQuery(api.vehicles.listAcquisitionBankOptions, asksOwner ? { orgId, purpose: "EDIT" } : "skip");

  const reasonNeeded = !yes && keepsReason(kind);
  const question = seen ? plain(words.question) : words.kind;
  const title = yes || !seen ? question : t(kind === "DEPOSIT" ? "ApvRefuseTitle_DEPOSIT" : "ApvRefuseTitle");
  const about = (
    <>
      {title !== question && <p className="font-bold">{question}</p>}
      <p className="mb-1 text-muted-foreground">
        <AskedBy page={page} item={item} />
      </p>
      <RequestFacts page={page} item={item} rest={seen ? read : { state: "ready", data: {} }} />
    </>
  );

  /** Why nothing can be sent. An answer that is on its way, or was not heard of again, has its own words. */
  function closed(): string | null {
    if (gone) return refusal;
    if (sent) return null;
    if (!live.item) return t(`ApvLeft_${live.why}`);
    if (live.item.waitsForOther) return t("ApvLeft_other");
    return yes ? (words.off?.why ?? null) : null;
  }

  async function submit(): Promise<boolean> {
    setTried(true);
    setRefusal(null);
    const stop = (text: string) => {
      setRefusal(text);
      return false;
    };
    const ownership = asksOwner ? buildOwnershipDecision(draft.ownership) : null;
    if (!held) {
      if (reasonNeeded && !draft.note.trim()) return false;
      if (receiving && (!draft.method || !bankKnown)) return false;
      if (yes && read.state === "loading") return stop(t("ApvReadingWait"));
      if (asksOwner && !ownership) return stop(t("ApvOwnerFirst"));
    }
    const outcome = await decisions.decide(item, status, {
      note: draft.note,
      method: draft.method,
      bankAccountId: required ? draft.bank : undefined,
      ownership: ownership ?? undefined,
      reviewedIntake: yes && edit?.intake?.length ? true : undefined,
    });
    if (!outcome.saved) {
      setGone(outcome.gone);
      return stop(outcome.why);
    }
    toast.success(t(yes ? "ApvApproved" : "ApvRefused"), {
      id: "approval-result",
      position: "top-center",
      duration: 2500,
      description: question,
    });
    return true;
  }

  const why = closed();
  // Nothing can be sent now, so there is no button that would send it. What was typed waits for the request to return.
  if (why !== null)
    return (
      <WorkDialog title={title} about={about} onClose={onClose}>
        <Refusal>{why}</Refusal>
        {draft.note.trim() && (
          <p className="mt-3">
            <span className="block text-muted-foreground">{t("ApvYouWrote")}</span>
            <bdi className="whitespace-pre-wrap">{draft.note}</bdi>
          </p>
        )}
      </WorkDialog>
    );
  const ok = yes ? words.ok : t(kind === "DEPOSIT" ? "ApvRefuseOk_DEPOSIT" : "ApvRefuse");
  return (
    <WorkDialog title={title} about={about} ok={held ? t("ApvSendSame") : ok} onSubmit={submit} onClose={onClose}>
      <p className="sm:col-span-full">
        <span className="block font-extrabold">{yes ? words.yesTitle : words.noTitle}</span>
        {yes ? words.yes : words.no}
      </p>
      {read.state === "ready" && read.data.balance?.decisionMode === "OWNER_SELF" && yes && (
        <p className="font-bold sm:col-span-full">{t("ApvOwnSelf")}</p>
      )}
      {held && <p className="font-bold sm:col-span-full">{t("ApvSameAnswer")}</p>}
      {/* What was sent stays in view, and cannot be changed while nobody knows whether it was saved. */}
      <fieldset disabled={held} className="contents">
        {receiving && (
          <div>
            <p className="mb-1.5 font-bold">{t("ApvHow")}</p>
            <PaymentMethodSelect<PaymentMethod>
              t={t}
              value={draft.method}
              onValueChange={(method) => change({ method, bank: undefined })}
              ariaLabel={t("ApvHow")}
              placeholder={t("DepositChooseMethod")}
            />
            {tried && !draft.method && <FieldError>{t("ApvHowNeeded")}</FieldError>}
          </div>
        )}
        {receiving && required && (
          <div>
            <DepositReceiptBankPicker
              id={`approval-bank-${opened.id}`}
              options={options}
              value={draft.bank}
              onChange={(bank) => change({ bank })}
            />
            {tried && !held && !bankKnown && <FieldError>{t("ApvBankNeeded")}</FieldError>}
          </div>
        )}
        {edit?.intake?.length ? <VehicleIntakeReview items={edit.intake} /> : null}
        {asksOwner && (
          <div className="sm:col-span-full">
            <ApprovalOwnershipChooser
              orgId={orgId}
              bankOptions={bankOptions}
              idPrefix={`approval-owner-${opened.id}`}
              draft={draft.ownership}
              onChange={(ownership) => change({ ownership })}
              t={t}
            />
          </div>
        )}
        {keepsReason(kind) && (!yes || kind === "CASH_BALANCE") && (
          <NoteField
            label={t(yes ? "ApvNoteField" : kind === "DEPOSIT" ? "ApvReason" : "ApvReasonKept")}
            optional={yes}
            value={draft.note}
            onChange={(text) => change({ note: kind === "CASH_BALANCE" ? text.slice(0, CASH_BALANCE_REASON_MAX) : text })}
            error={tried && reasonNeeded && !draft.note.trim() ? t("ApvReasonNeeded") : undefined}
          />
        )}
      </fieldset>
      {!yes && !keepsReason(kind) && <p className="text-muted-foreground sm:col-span-full">{t("ApvNoReason")}</p>}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}
