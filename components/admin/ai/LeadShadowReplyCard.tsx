"use client";

import { useId, useState, type ReactNode } from "react";
import { CalendarClock, Car, Check, Loader2, TriangleAlert, UserRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { leadDate } from "@/components/leads/leadDates";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateVehicleStatus } from "@/lib/i18n/statusLabels";
import {
  failureLabel,
  intentLabel,
  platformLabel,
  transmissionLabel,
  VERDICT_ORDER,
  VERDICTS,
  type ShadowReply,
  type ShadowVerdict,
} from "@/components/admin/ai/leadShadowLabels";

const REPLY_DIRECTION = { en: "ltr", ar: "rtl" } as const;
const mileageFormat = new Intl.NumberFormat("en-US");

function Fact({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="break-words text-foreground">
        <bdi>{children}</bdi>
      </dd>
    </div>
  );
}

function CarFacts({ reply }: Readonly<{ reply: ShadowReply }>) {
  const { t } = useLanguage();
  const facts = reply.vehicleFacts;
  if (!facts) {
    return reply.vehicleLabel ? (
      <p className="text-sm text-muted-foreground">{t("AiAdminShadowFactsMissing")}</p>
    ) : null;
  }
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">{t("AiAdminShadowFacts")}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">
        <Fact label={t("Status")}>{translateVehicleStatus(facts.status, t)}</Fact>
        <Fact label={t("Mileage")}>
          {mileageFormat.format(facts.mileage)} {t("KilometersShort")}
        </Fact>
        <Fact label={t("Color")}>{facts.color}</Fact>
        <Fact label={t("Transmission")}>{transmissionLabel(facts.transmission, t)}</Fact>
        <Fact label={t("AiAdminShadowInspection")}>
          {t(facts.inspectionPassed ? "AiAdminShadowInspectionPassed" : "AiAdminShadowInspectionNotPassed")}
        </Fact>
        <Fact label={t("VIN")}>{facts.vin || t("NotRecorded")}</Fact>
      </dl>
    </div>
  );
}

/** What would have been sent. A failed row has none of this, so it shows its reason instead. */
function ReplyBody({ reply }: Readonly<{ reply: ShadowReply }>) {
  const { t } = useLanguage();
  return (
    <>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-muted-foreground">{t("AiAdminShadowReplyLabel")}</p>
        {reply.replyText ? (
          <p
            lang={reply.locale}
            dir={reply.locale ? REPLY_DIRECTION[reply.locale] : "auto"}
            className="whitespace-pre-wrap break-words rounded-lg bg-muted px-4 py-3 text-base leading-relaxed text-foreground"
          >
            {reply.replyText}
          </p>
        ) : (
          <p className="rounded-lg border border-dashed border-border px-4 py-3 text-sm text-muted-foreground">
            {t("AiAdminShadowNoReplyText")}
          </p>
        )}
      </div>

      {(reply.handover || reply.visitRequest) && (
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-foreground">
          {reply.handover && (
            <p className="flex items-center gap-2">
              <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{t("AiAdminShadowHandover")}</span>
            </p>
          )}
          {reply.visitRequest && (
            <p className="flex items-center gap-2">
              <CalendarClock className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{t("AiAdminShadowVisit")}</span>
              <bdi dir="ltr">{`${reply.visitRequest.date} ${reply.visitRequest.time}`}</bdi>
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-muted-foreground">{t("AiAdminShadowUnderstood")}</span>
        {(reply.intents ?? []).map((intent) => (
          <Badge key={intent} variant="outline" className="font-medium">
            {intentLabel(intent, t)}
          </Badge>
        ))}
      </div>

      <CarFacts reply={reply} />
    </>
  );
}

/** `onRate` settles when the save has, and reports its own failure. */
export function LeadShadowReplyCard({ reply, showOriginal, onRate }: Readonly<{
  reply: ShadowReply;
  showOriginal: boolean;
  onRate: (verdict: ShadowVerdict, correctionText?: string) => Promise<boolean>;
}>) {
  const { t, locale } = useLanguage();
  const [saving, setSaving] = useState<ShadowVerdict | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const editId = useId();
  const canCorrect = showOriginal && reply.originalMessage !== undefined;

  async function rate(verdict: ShadowVerdict, correctionText?: string) {
    if (saving || (verdict === reply.verdict && correctionText === undefined)) return;
    setSaving(verdict);
    try {
      if (await onRate(verdict, correctionText)) setEditing(false);
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-xs text-muted-foreground">
            {platformLabel(reply.platform, t)} · <bdi>{leadDate(reply._creationTime, locale, true)}</bdi>
          </p>
        </div>
        {reply.vehicleLabel && (
          <p className="flex items-center gap-2 text-sm text-foreground">
            <Car className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <bdi className="min-w-0 break-words">{reply.vehicleLabel}</bdi>
          </p>
        )}
      </div>

      {showOriginal && (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground">
            {t(reply.originalMessageExact === false ? "AiAdminShadowOriginalWithContext" : "AiAdminShadowOriginal")}
          </p>
          <p dir="auto" className="whitespace-pre-wrap break-words rounded-lg border border-border px-4 py-3">
            {reply.originalMessage ?? t(reply.originalMessage === null ? "AiAdminShadowOriginalMissing" : "AiAdminShadowOriginalRestricted")}
          </p>
        </div>
      )}

      {reply.status === "failed" ? (
        <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
          <div className="min-w-0">
            <p className="font-medium text-foreground">{t("AiAdminShadowFailed")}</p>
            <p className="break-words text-muted-foreground">{failureLabel(reply.failureReason, t)}</p>
          </div>
        </div>
      ) : (
        <>
          <ReplyBody reply={reply} />
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4">
            <div role="group" aria-label={t("AiAdminShadowRateLabel")} className="flex flex-wrap gap-2">
              {VERDICT_ORDER.map((verdict) => {
                const current = reply.verdict === verdict;
                return (
                  // `aria-disabled`, not `disabled`: a disabled button drops the keyboard focus it holds.
                  <Button
                    key={verdict}
                    type="button"
                    variant={current ? "default" : "outline"}
                    aria-pressed={current}
                    aria-disabled={saving !== null}
                    aria-busy={saving === verdict}
                    className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
                    onClick={() => {
                      if (saving) return;
                      if (verdict === "wrong_reply") {
                        if (editing) return;
                        setDraft(canCorrect ? reply.correctionText ?? reply.replyText ?? "" : "");
                        setEditing(true);
                      } else {
                        void rate(verdict);
                      }
                    }}
                  >
                    {saving === verdict ? (
                      <Loader2 className="motion-safe:animate-spin" aria-hidden="true" />
                    ) : (
                      current && <Check aria-hidden="true" />
                    )}
                    {t(VERDICTS[verdict].label)}
                  </Button>
                );
              })}
            </div>
            {reply.ratedAt && (
              <p className="text-xs text-muted-foreground">
                {interpolate(t("AiAdminShadowRatedOn"), { date: leadDate(reply.ratedAt, locale, true) })}
              </p>
            )}
          </div>
          {editing ? (
            <form className="space-y-2" onSubmit={(event) => {
              event.preventDefault();
              if (canCorrect && draft.trim()) void rate("wrong_reply", draft);
            }}>
              {canCorrect ? (
                <>
                  <label htmlFor={editId} className="text-sm font-medium">{t("AiAdminShadowCorrection")}</label>
                  <Textarea id={editId} dir="auto" maxLength={2000} value={draft} disabled={saving !== null}
                    onChange={(event) => setDraft(event.target.value)} />
                  <p className="text-xs text-muted-foreground">{t("AiAdminShadowCorrectionHint")}</p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">{t("AiAdminShadowCorrectionAccess")}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {canCorrect && <Button type="submit" disabled={!draft.trim() || saving !== null}>{t("Save")}</Button>}
                {reply.verdict !== "wrong_reply" && (
                  <Button type="button" variant="outline" disabled={saving !== null} onClick={() => void rate("wrong_reply")}>
                    {t("AiAdminShadowRateOnly")}
                  </Button>
                )}
                <Button type="button" variant="ghost" disabled={saving !== null} onClick={() => setEditing(false)}>
                  {t("Cancel")}
                </Button>
              </div>
            </form>
          ) : canCorrect && reply.correctionText && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t("AiAdminShadowCorrection")}</p>
              <p dir="auto" className="whitespace-pre-wrap break-words rounded-lg border border-border px-4 py-3">{reply.correctionText}</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
