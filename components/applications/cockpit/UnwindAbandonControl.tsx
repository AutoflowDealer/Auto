"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

/** The same limit the server holds an unwind reason to. */
export const MAX_TEXT_CHARS = 500;

export function AbandonControl({
  submitting,
  t,
  onAbandon,
}: Readonly<{ submitting: boolean; t: (key: string) => string; onAbandon: (reason: string) => void | Promise<void> }>) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const wasAsking = useRef(false);
  useEffect(() => {
    if (asking && !wasAsking.current) setReason("");
    wasAsking.current = asking;
  }, [asking]);
  const trimmed = reason.trim();

  if (!asking) {
    return (
      <div className="border-t pt-3">
        <Button type="button" variant="ghost" size="sm" disabled={submitting} data-testid="deal-unwind-abandon" onClick={() => setAsking(true)}>
          {t("UnwindAbandonAction")}
        </Button>
      </div>
    );
  }
  return (
    <div className="space-y-2 border-t pt-3">
      <p className="text-sm text-muted-foreground">{t("UnwindAbandonExplain")}</p>
      <Label htmlFor="deal-unwind-abandon-reason">{t("UnwindReasonLabel")}</Label>
      <Textarea
        id="deal-unwind-abandon-reason"
        rows={2}
        maxLength={MAX_TEXT_CHARS}
        value={reason}
        disabled={submitting}
        onChange={(event) => setReason(event.target.value)}
      />
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={() => setAsking(false)}>
          {t("Cancel")}
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          data-testid="deal-unwind-abandon-confirm"
          disabled={submitting || trimmed === ""}
          onClick={() => void onAbandon(trimmed)}
        >
          {submitting && <Loader2 className="me-2 h-4 w-4 animate-spin" aria-hidden />}
          {t("UnwindAbandonConfirm")}
        </Button>
      </div>
    </div>
  );
}
