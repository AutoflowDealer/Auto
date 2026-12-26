import { useState } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { leadDate } from "./leadDates";
import { leadSource } from "./leadDisplay";
import type { LeadStage } from "./LeadStage";
import { isLostReason } from "./leadView";
import type { LeadHistory, LeadSaid } from "./useLeadReads";

type Entry = LeadHistory[number];

const SHOWN = 10;
const FIELDS: Record<string, string> = {
  stage: "ProspectStage",
  assignedUserId: "ProspectSeller",
  customerId: "ProspectWho",
  vehicleId: "ProspectWhichCar",
  source: "ProspectSource",
  notes: "ProspectNote",
  lostReason: "ProspectWhy",
  adFollowUp: "AdsFollowUp",
};
const DONE: Record<Entry["action"], string> = {
  CREATED: "ProspectDidCreate",
  STAGE_CHANGED: "ProspectDidStage",
  ASSIGNED: "ProspectDidGive",
  UNASSIGNED: "ProspectDidUngive",
  UPDATED: "ProspectDidUpdate",
  DELETED: "ProspectDidRemove",
  RESTORED: "ProspectDidRestore",
  NOTE: "ProspectDidNote",
};

/** A stored value in words: stages, sources and reasons are kept as keys, the rest as it was written then. */
function valueText(said: LeadSaid, field: string | undefined, value: string): string {
  if (field === "stage") return said.stageName(value as LeadStage);
  if (field === "source") return leadSource(value, said.locale);
  if (field === "adFollowUp") {
    if (value === "contacted") return said.t("AdsOutcomeContacted");
    if (value === "no_answer") return said.t("AdsOutcomeNoAnswer");
  }
  return isLostReason(value) ? said.t(`ProspectLost_${value}`) : value;
}

/** One step: what was done, from what to what, and by whom. */
function Step({ entry, said }: Readonly<{ entry: Entry; said: LeadSaid }>) {
  const { t, locale } = said;
  const { action, field, fromValue, toValue, note } = entry;
  // A removal keeps the stage it had, which says nothing about the removal.
  const values = action !== "DELETED" && action !== "RESTORED" && action !== "NOTE";
  const what = action === "UPDATED" && field && FIELDS[field] ? `${t(DONE.UPDATED)}: ${t(FIELDS[field])}` : t(DONE[action]);
  return (
    <li className="border-t py-3 first:border-t-0">
      <p className="font-bold">{what}</p>
      {values && (toValue || (fromValue && action !== "CREATED")) && (
        <p>
          {fromValue && action !== "CREATED" && (
            <>
              <span className="text-muted-foreground">{t("ProspectDidFrom")}</span> <bdi>{valueText(said, field, fromValue)}</bdi>{" "}
            </>
          )}
          {toValue && (
            <>
              {fromValue && action !== "CREATED" && <span className="text-muted-foreground">{t("ProspectDidTo")} </span>}
              <bdi>{valueText(said, field, toValue)}</bdi>
            </>
          )}
        </p>
      )}
      {note && (
        <p dir="auto" className="whitespace-pre-wrap">
          {isLostReason(note) ? t(`ProspectLost_${note}`) : note}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        <bdi>{entry.isSystemActor ? t("ProspectDidItself") : entry.actorName}</bdi> · {leadDate(entry.createdAt, locale, true)}
      </p>
    </li>
  );
}

/** Every step and who did it, newest first. The server writes it; nobody can change it. */
export function LeadActivityTrail({ entries, said }: Readonly<{ entries: LeadHistory; said: LeadSaid }>) {
  const { t } = said;
  const [all, setAll] = useState(false);
  if (entries.length === 0) return <p>{t("ProspectNoHistory")}</p>;
  return (
    <>
      <ol>
        {(all ? entries : entries.slice(0, SHOWN)).map((entry) => (
          <Step key={entry._id} entry={entry} said={said} />
        ))}
      </ol>
      {!all && entries.length > SHOWN && (
        <button type="button" onClick={() => setAll(true)} className={outlineButton}>
          {t("WorkMore")}
        </button>
      )}
    </>
  );
}
