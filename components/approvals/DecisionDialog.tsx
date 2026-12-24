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
import { keepsReason, type Decision, type Request } from "./approvalItems";
import { AskedBy, RequestFacts, type Page } from "./RequestParts";
import { plain, wordsOf } from "./requestWords";
import { useRest } from "./useApprovalReads";
import type { Decisions } from "./useDecisions";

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
 * The second step of every answer: the request as it was when the dialog opened, what the answer
 * does, and only what the answer needs. `blocked` is as the list says it now.
 */
export function DecisionDialog({ page, item, status, blocked, decisions, onClose }: Readonly<{
  page: Page;
  item: Request;
  status: Decision;
  blocked: boolean;
  decisions: Decisions;
  onClose: () => void;
}>) {
  const { orgId, say } = page;
  const { t } = say;
  const { kind } = item;
  const yes = status === "APPROVED";
  const words = wordsOf(say, yes && blocked ? { ...item, approvalBlocked: true } : item);
  const rest = useRest(orgId, item);
  const draft = decisions.draftOf(item, status);
  const change = (next: Partial<typeof draft>) => decisions.setDraft(item, status, next);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  const receiving = yes && kind === "DEPOSIT";
  const { required, options } = useDepositReceiptBankOptions(
    receiving ? orgId : undefined,
    receiving ? draft.method : undefined,
    item.currency ?? say.currency,
  );
  const bankKnown = !required || (options?.banks.some(({ _id }) => _id === draft.bank) ?? false);

  // Whether a new car's owner has to be named is known only from the whole request.
  const newCar = yes && kind === "VEHICLE_EDIT" && item.requestType === "CREATE";
  const edit = rest.state === "ready" ? rest.data.edit : undefined;
  const asksOwner = newCar && edit !== undefined && needsOwnershipDecision(edit.payload);
  const bankOptions = useQuery(api.vehicles.listAcquisitionBankOptions, asksOwner ? { orgId, purpose: "EDIT" } : "skip");

  const held = decisions.heldAnswer(item);
  const note = held?.note ?? draft.note;
  const reasonNeeded = !yes && keepsReason(kind);
  const title = yes ? plain(words.question) : t(kind === "DEPOSIT" ? "ApvRefuseTitle_DEPOSIT" : "ApvRefuseTitle");
  const about = (
    <>
      {!yes && <p className="font-bold">{plain(words.question)}</p>}
      <p className="mb-1 text-muted-foreground">
        <AskedBy page={page} item={item} />
      </p>
      <RequestFacts page={page} item={item} rest={rest} />
    </>
  );

  async function submit(): Promise<boolean> {
    setTried(true);
    setRefusal(null);
    if (reasonNeeded && !note.trim()) return false;
    if (receiving && (!draft.method || !bankKnown)) return false;
    const stop = (text: string) => {
      setRefusal(text);
      return false;
    };
    if (yes && rest.state === "loading") return stop(t("ApvReadingWait"));
    if (newCar && !edit) return stop(t("ApvRestNeeded"));
    const ownership = asksOwner ? buildOwnershipDecision(draft.ownership) : null;
    if (asksOwner && !ownership) return stop(t("ApvOwnerFirst"));
    const outcome = await decisions.decide(item, status, {
      note,
      method: draft.method,
      bankAccountId: required ? draft.bank : undefined,
      ownership: ownership ?? undefined,
    });
    if (!outcome.saved) {
      setGone(outcome.gone);
      return stop(outcome.why);
    }
    toast.success(t(yes ? "ApvApproved" : "ApvRefused"), {
      id: "approval-result",
      position: "top-center",
      duration: 2500,
      description: plain(words.question),
    });
    return true;
  }

  // Nothing can be sent any more, so there is no button that would send it.
  if (gone || (yes && blocked))
    return (
      <WorkDialog title={title} about={about} onClose={onClose}>
        <Refusal>{gone ? refusal : (words.off?.why ?? null)}</Refusal>
      </WorkDialog>
    );
  return (
    <WorkDialog
      title={title}
      about={about}
      ok={yes ? words.ok : t(kind === "DEPOSIT" ? "ApvRefuseOk_DEPOSIT" : "ApvRefuse")}
      onSubmit={submit}
      onClose={onClose}
    >
      <p className="sm:col-span-full">
        <span className="block font-extrabold">{yes ? words.yesTitle : words.noTitle}</span>
        {yes ? words.yes : words.no}
      </p>
      {rest.state === "ready" && rest.data.balance?.decisionMode === "OWNER_SELF" && yes && (
        <p className="font-bold sm:col-span-full">{t("ApvOwnSelf")}</p>
      )}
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
            id={`approval-bank-${item.id}`}
            options={options}
            value={draft.bank}
            onChange={(bank) => change({ bank })}
          />
          {tried && !bankKnown && <FieldError>{t("ApvBankNeeded")}</FieldError>}
        </div>
      )}
      {asksOwner && (
        <div className="sm:col-span-full">
          <ApprovalOwnershipChooser
            orgId={orgId}
            bankOptions={bankOptions}
            idPrefix={`approval-owner-${item.id}`}
            draft={draft.ownership}
            onChange={(ownership) => change({ ownership })}
            t={t}
          />
        </div>
      )}
      {keepsReason(kind) &&
        (!yes || kind === "CASH_BALANCE") &&
        (held ? (
          <p className="sm:col-span-full">
            <span className="block font-bold">{t("ApvSameAnswer")}</span>
            {note && <bdi>{note}</bdi>}
          </p>
        ) : (
          <NoteField
            label={t(yes ? "ApvNoteField" : kind === "DEPOSIT" ? "ApvReason" : "ApvReasonKept")}
            optional={yes}
            value={note}
            onChange={(text) => change({ note: kind === "CASH_BALANCE" ? text.slice(0, CASH_BALANCE_REASON_MAX) : text })}
            error={tried && reasonNeeded && !note.trim() ? t("ApvReasonNeeded") : undefined}
          />
        ))}
      {!yes && !keepsReason(kind) && <p className="text-muted-foreground sm:col-span-full">{t("ApvNoReason")}</p>}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}
