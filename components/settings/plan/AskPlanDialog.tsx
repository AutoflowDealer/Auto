"use client";
import { useEffect, useRef, useState } from "react";
import { useAction } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ChoiceField, NoteField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { carsInWords, peopleInWords, planName, planRoom, type Plan, type PlanId, type Usage } from "./planFacts";

/** The start of the server's refusal when a dealership asks too often (convex/email.ts sends it as plain English). */
const TOO_MANY = "Too many upgrade requests";

/**
 * Asks the AutoFlow team for a plan. The server emails them and does not say whether the email went
 * out, so nothing here says it arrived. An action is not retried by Convex: after a failure the
 * request may have gone through, and the words say that too.
 */
export function AskPlanDialog({ orgId, choices, usage, onAsked, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** One plan, or a few to choose from. */
  choices: readonly Plan[];
  usage: Usage;
  onAsked: (plan: PlanId) => void;
  onClose: () => void;
}>) {
  const { t, locale } = useLanguage();
  const requestUpgrade = useAction(api.subscriptions.requestUpgrade);
  const [chosen, setChosen] = useState<PlanId | null>(choices.length === 1 ? choices[0].id : null);
  const [phone, setPhone] = useState("");
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const reason = useRef<HTMLParagraphElement>(null);
  // Sending switched the fields off, and the keyboard with them: it goes on from the reason.
  useEffect(() => {
    if (refused) reason.current?.focus();
  }, [refused]);
  const plan = choices.find((one) => one.id === chosen);

  async function send(): Promise<boolean> {
    setTried(true);
    setRefused(null);
    const wantedPhone = phone.trim();
    if (!plan || !wantedPhone) return false;
    try {
      await requestUpgrade({ orgId, targetPlan: plan.id, phone: wantedPhone, message: note.trim() || undefined });
    } catch (error) {
      console.error(error);
      setRefused(t(getErrorMessage(error).startsWith(TOO_MANY) ? "BillAskTooMany" : "BillAskUnknown"));
      return false;
    }
    onAsked(plan.id);
    return true;
  }

  const title = choices.length === 1 ? interpolate(t("BillAskTitle"), { plan: planName(t, choices[0].id) }) : t("BillAskBigger");
  const room = plan && planRoom({ t, locale }, plan);
  return (
    <WorkDialog title={title} note={t("BillAskNote")} ok={t("BillSend")} onSubmit={send} onClose={onClose}>
      {choices.length > 1 && (
        <ChoiceField
          wide
          label={t("BillWhichPlan")}
          value={chosen}
          onChange={setChosen}
          options={choices.map((one) => [one.id, planName(t, one.id)] as const)}
          error={tried && !plan ? t("BillNeedPlan") : undefined}
        />
      )}
      {plan && (
        <p className="sm:col-span-full">
          {room
            ? interpolate(t("BillRoomFor"), {
                room,
                cars: carsInWords({ t, locale }, usage.vehicleCount),
                people: peopleInWords({ t, locale }, usage.memberCount),
              })
            : t("BillRoomForAll")}
        </p>
      )}
      <TextField
        wide
        label={t("BillPhone")}
        value={phone}
        onChange={setPhone}
        error={tried && !phone.trim() ? t("BillNeedPhone") : undefined}
      />
      <NoteField optional label={t("BillNote")} value={note} onChange={setNote} />
      {refused && (
        <p ref={reason} role="alert" tabIndex={-1} className="font-bold text-(--show-accent-text) outline-none sm:col-span-full">
          {refused}
        </p>
      )}
    </WorkDialog>
  );
}
