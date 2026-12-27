"use client";

import { useId, useState, type FormEvent } from "react";
import Link from "next/link";
import { useAction, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { PageHeader, SectionCard } from "@/components/admin/ui";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

type Turn = { customer: string; reply: string; handover: boolean };
type TestVehicle = { id: Id<"vehicles">; label: string };
type ChatProps = Readonly<{ orgId: Id<"organizations">; backHref: string }>;

function TestChat({ orgId }: Pick<ChatProps, "orgId">) {
  const { t } = useLanguage();
  const cars = useQuery(api.leadAgent.playgroundCars, { orgId });
  const send = useAction(api.leadAgent.playCustomerMessage);
  const [vehicle, setVehicle] = useState<TestVehicle>();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<"limit" | "failed" | null>(null);
  const inputId = useId();

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const customer = draft.trim();
    if (sending || !customer) return;
    setSending(true);
    setError(null);
    try {
      const result = await send({
        orgId, vehicleId: vehicle?.id, text: customer, isFirstReply: !turns.some((turn) => turn.reply),
      });
      if (!result.ok) {
        setError(result.reason === "limit" ? "limit" : "failed");
        return;
      }
      setTurns((previous) => [...previous, { customer, reply: result.text, handover: result.handover }]);
      setDraft("");
    } catch {
      setError("failed");
    } finally {
      setSending(false);
    }
  }

  return (
    <SectionCard bodyClassName="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">
          {t("AiAdminPlaygroundVehicle")}
          <select className="h-9 max-w-full rounded-md border border-input bg-background px-2"
            value={vehicle?.id ?? ""} disabled={sending || cars === undefined || turns.length > 0}
            onChange={(event) => setVehicle(cars?.find((car) => car.id === event.target.value))}>
            <option value="">{t(cars === undefined ? "Loading" : "AiAdminPlaygroundNoVehicle")}</option>
            {(cars ?? []).map((car) => <option key={car.id} value={car.id}>{car.label}</option>)}
            {vehicle && !cars?.some((car) => car.id === vehicle.id) && (
              <option value={vehicle.id}>{vehicle.label}</option>
            )}
          </select>
        </label>
        <Button variant="outline" disabled={sending} onClick={() => {
          setTurns([]);
          setVehicle(undefined);
          setDraft("");
          setError(null);
        }}>
          {t("AiAdminPlaygroundReset")}
        </Button>
      </div>
      <div role="log" aria-label={t("AiAdminPlaygroundTitle")} className="space-y-4">
        {turns.map((turn, index) => (
          <div key={index} className="grid gap-2">
            <div className="me-auto max-w-[90%] space-y-1 rounded-lg border border-border px-3 py-2">
              <p className="text-xs text-muted-foreground">{t("AiAdminShadowOriginal")}</p>
              <p dir="auto" className="whitespace-pre-wrap break-words">{turn.customer}</p>
            </div>
            <div className="ms-auto max-w-[90%] space-y-1 rounded-lg bg-muted px-3 py-2">
              <p className="text-xs text-muted-foreground">{t("AiAdminShadowReplyLabel")}</p>
              <p dir="auto" className="whitespace-pre-wrap break-words">{turn.reply || t("AiAdminShadowNoReplyText")}</p>
              {turn.handover && <p className="text-xs text-muted-foreground">{t("AiAdminShadowHandover")}</p>}
            </div>
          </div>
        ))}
      </div>
      <form className="space-y-2" onSubmit={(event) => void sendMessage(event)}>
        <label htmlFor={inputId} className="text-sm font-medium">{t("AiAdminPlaygroundCompose")}</label>
        <Textarea id={inputId} dir="auto" maxLength={4000} value={draft} disabled={sending}
          onChange={(event) => setDraft(event.target.value)} />
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {t(error === "limit" ? "AiAdminPlaygroundLimit" : "AiAdminPlaygroundFailed")}
          </p>
        )}
        <Button type="submit" disabled={sending || cars === undefined || !draft.trim()}>
          {t(sending ? "Loading" : "AiAdminPlaygroundSend")}
        </Button>
      </form>
    </SectionCard>
  );
}

export function LeadAgentPlayground({ orgId, backHref }: ChatProps) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  return (
    <div className="space-y-5">
      <PageHeader title={t("AiAdminPlaygroundTitle")} description={t("AiAdminPlaygroundHint")} actions={
        <Button variant="outline" asChild><Link href={backHref}>{t("Back")}</Link></Button>
      } />
      <MoneySurfaceErrorBoundary key={`${orgId}:${attempt}`} fallback={
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p>{t("AiAdminPlaygroundFailed")}</p>
          <Button variant="outline" onClick={() => setAttempt(attempt + 1)}>{t("QueueRetry")}</Button>
        </div>
      }>
        <TestChat orgId={orgId} />
      </MoneySurfaceErrorBoundary>
    </div>
  );
}
