"use client";
import { useState } from "react";
import { useMutation } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { SettingsDialog, type SaveAnswer } from "@/components/settings/SettingsDialog";
import { inText } from "@/components/settings/settingsChange";
import { TextField } from "@/components/tasks/TaskFields";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { nameOf, readRate, type Person } from "./teamFacts";
import { refusalKey } from "./teamRefusals";
import { ChangedElsewhere, useAgreed } from "./useAgreed";

/** "12.5%", left to right in both languages (Unicode isolates). */
export const percent = (rate: number) => `\u2066${rate}%\u2069`;

export function RateDialog({ orgId, person, over, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** As it is now, not as it was when the dialog opened. */
  person: Person;
  over: boolean;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const updateRate = useMutation(api.memberships.updateCommissionRate);
  const [typed, setTyped] = useState(() => String(person.commissionRate));
  const [problem, setProblem] = useState<string>();
  const stored = useAgreed(person.commissionRate);
  const name = nameOf(person, t);

  async function save(): Promise<SaveAnswer> {
    const rate = readRate(typed, person.commissionRate);
    setProblem(typeof rate === "string" ? t(rate) : undefined);
    if (typeof rate === "string") return false;
    // Already so: sending it would only give the person a notice about nothing.
    if (rate === stored.current()) return null;
    if (!stored.stillAgreed()) return false;
    const crossed = await stored.send(rate, () => updateRate({ orgId, membershipId: person._id, commissionRate: rate }));
    return crossed
      ? interpolate(t("CrewAlsoChanged"), { now: percent(stored.current()) })
      : interpolate(t("CrewRateSaved"), { name: inText(name), rate: percent(rate) });
  }
  return (
    <SettingsDialog
      title={interpolate(t("CrewRateTitle"), { name: inText(name) })}
      about={
        <span className="flex flex-wrap justify-between gap-x-4">
          <span className="text-muted-foreground">{t("CrewRateNow")}</span> <b>{percent(person.commissionRate)}</b>
        </span>
      }
      note={t("CrewRateFuture")}
      ok={t("CrewRateSave")}
      onSave={save}
      onClose={onClose}
      over={over}
      sayRefusal={(error) => t(refusalKey(error))}
    >
      <TextField
        wide
        label={t("CrewRateField")}
        hint={t("CrewRateHint")}
        inputMode="decimal"
        value={typed}
        onChange={setTyped}
        error={problem}
      />
      {stored.changed && (
        <ChangedElsewhere stops={stored.stops}>
          {interpolate(t("CrewRateElsewhere"), { now: percent(person.commissionRate) })}
        </ChangedElsewhere>
      )}
    </SettingsDialog>
  );
}
