"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import { isConvexError } from "@/lib/errors";
import { collectionActionErrorMessage, toastChequeActionError, type reviewedChequeRow } from "./collections/collectionActionErrorMessage";
import { isChangedSinceReview } from "@/lib/reviewedCheque";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/sonner";
import type { Track } from "./cheques/useUnanswered";
import { ReceiptBankSelect, useReceiptBankOptions } from "./ReceiptBankSelect";

/** One destination choice for both customer-cheque clearing screens. */
export function ClearChequeBankDialog({ orgId, chequeId, chequeLabel, reviewed, track, onClose, onCleared }: Readonly<{
  orgId: Id<"organizations">;
  chequeId: Id<"postDatedCheques"> | null;
  chequeLabel: string;
  /** SCRUM-974: the row as it was when Clear was pressed. */
  reviewed?: Partial<ReturnType<typeof reviewedChequeRow>>;
  /**
   * From a screen that keeps a cheque from being sent again until it is answered: there the window can be left while it
   * saves. Without it, the window stays until the answer comes.
   */
  track?: Track;
  onClose: () => void;
  onCleared: () => void;
}>) {
  const { t, locale } = useLanguage();
  const clearCheque = useMutation(api.collections.clearCheque);
  const command = useCommandIdentity();
  const [attempts, setAttempts] = useState(() => new Map<string, { id: Id<"bankAccounts">; name: string; reviewed: typeof reviewed }>());
  const [selection, setSelection] = useState<{ chequeId: Id<"postDatedCheques">; bankId: string } | null>(null);
  const [saving, setSaving] = useState<readonly string[]>([]);
  const busy = chequeId !== null && saving.includes(chequeId);
  const stays = busy && !track;
  /** The cheque in the window now, for an answer that comes after the window was left. */
  const shown = useRef(chequeId);
  useEffect(() => {
    shown.current = chequeId;
  }, [chequeId]);
  const [failure, setFailure] = useState<{ chequeId: Id<"postDatedCheques">; text: string } | null>(null);
  const selectedBank = selection?.chequeId === chequeId ? selection.bankId : "";
  const frozenBank = chequeId ? attempts.get(chequeId) ?? null : null;
  const error = failure?.chequeId === chequeId ? failure.text : "";
  const bankOptions = useReceiptBankOptions(orgId, chequeId !== null, frozenBank?.id ?? selectedBank);

  async function submit() {
    if (!chequeId || busy) return;
    const priorBank = attempts.get(chequeId);
    if (!priorBank && !bankOptions.chosenOffered) return;
    const bankAccountId = priorBank?.id ?? selectedBank as Id<"bankAccounts">;
    const bankName = priorBank?.name ?? bankOptions.banks?.find((bank) => bank._id === bankAccountId)?.name ?? bankAccountId;
    // A retry is the same command: the reviewed state stays with the bank and the key.
    const sent = priorBank ? priorBank.reviewed : reviewed;
    const intent = `clear-cheque:${chequeId}`;
    setAttempts((previous) => new Map(previous).set(chequeId, { id: bankAccountId, name: bankName, reviewed: sent }));
    setSaving((previous) => [...previous, chequeId]);
    setFailure(null);
    try {
      const answer = clearCheque({ orgId, chequeId, bankAccountId, idempotencyKey: command.for(intent), ...sent });
      await (track ? track(answer) : answer);
      setAttempts((previous) => {
        const next = new Map(previous);
        next.delete(chequeId);
        return next;
      });
      command.retire(intent);
      setSelection((previous) => (previous?.chequeId === chequeId ? null : previous));
      onCleared();
      onClose();
    } catch (failure) {
      // A server refusal rolled back its transaction; a transport failure may
      // have completed, so keep the original bank and key for that retry.
      if (isConvexError(failure)) {
        setAttempts((previous) => {
          const next = new Map(previous);
          next.delete(chequeId);
          return next;
        });
        command.retire(intent);
      }
      if (isChangedSinceReview(failure)) toastChequeActionError(failure, locale, t, onClose);
      else if (shown.current === chequeId) setFailure({ chequeId, text: collectionActionErrorMessage(failure, locale, t) });
      else toast.error(collectionActionErrorMessage(failure, locale, t));
    } finally {
      setSaving((previous) => previous.filter((id) => id !== chequeId));
    }
  }

  return (
    <Dialog open={chequeId !== null} onOpenChange={(open) => { if (!open && !stays) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("ConfirmChequeClear" as any)}</DialogTitle>
          <DialogDescription><bdi dir="auto">{chequeLabel}</bdi></DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="cheque-clear-bank">{t("ReceiptBankAccount" as any)}</Label>
          <ReceiptBankSelect id="cheque-clear-bank" value={frozenBank?.id ?? selectedBank}
            onChange={(bankId) => { if (chequeId) setSelection({ chequeId, bankId }); }}
            bankOptions={bankOptions} disabled={busy || frozenBank !== null} />
          {frozenBank && !bankOptions.chosenOffered &&
            <p role="status" className="text-xs text-muted-foreground">{t("ChequeClearRetryBank" as any)} <bdi>{frozenBank.name}</bdi></p>}
        </div>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={stays} onClick={onClose}>{t("Cancel" as any)}</Button>
          <Button disabled={busy || (!frozenBank && !bankOptions.chosenOffered)} onClick={submit}>
            {busy ? t("Saving" as any) : t("Clear" as any)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
