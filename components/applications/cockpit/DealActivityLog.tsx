import type { DealCockpitData } from "./DealStagePresentation";
import { rowLine, rowList, rowNote } from "./SectionRows";

export function DealActivityLog({
  entries,
  formatMoment,
  statusLabel,
  t,
}: Readonly<{
  entries: DealCockpitData["timeline"];
  /** Returns null for an unrenderable timestamp so the status can still show. */
  formatMoment: (moment: number | undefined) => string | null;
  statusLabel: (status: string) => string;
  t: (key: string) => string;
}>) {
  if (entries.length === 0) return <p className="text-muted-foreground">{t("StatusLogEmpty")}</p>;
  return (
    <ul className={rowList}>
      {entries.map((entry, index) => {
        const dateLabel = formatMoment(entry.changedAt);
        return (
          <li key={`${entry.changedAt ?? "no-date"}-${index}`} className={rowLine}>
            <p>{statusLabel(entry.toStatus)}</p>
            <p className={rowNote}>
              <bdi>{entry.actorName}</bdi>
              {/* The status is stated whether or not its moment is known: `format`
                  throws on an unrenderable input, which would lose the whole screen. */}
              {dateLabel !== null && (
                <>
                  {" · "}
                  <bdi>{dateLabel}</bdi>
                </>
              )}
            </p>
          </li>
        );
      })}
    </ul>
  );
}
