"use client";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { outlineButton } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { wholeDay } from "../journal/bits";
import { Reading } from "../journal/Reading";
import { MinorAmount } from "../page/MoneyLine";

/** Half a year of monthly events. */
const FIRST = 6;

/** What happened to an item, the newest first, as the server sends it. */
export function AssetHistory({ orgId, assetId }: Readonly<{ orgId: Id<"organizations">; assetId: Id<"fixedAssets"> }>) {
  const { t, locale } = useLanguage();
  const events = useQuery(api.fixedAssets.listEvents, { orgId, assetId });
  const [all, setAll] = useState(false);
  // The button goes away when it is pressed, so the focus moves to the first event that it brought.
  const firstMore = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (all) firstMore.current?.focus();
  }, [all]);
  if (events === undefined) return <Reading label={t("Loading")} />;
  if (events.length === 0) return <p className="text-muted-foreground">{t("OwnHistoryNone")}</p>;
  return (
    <>
      <ul className="border-t">
        {(all ? events : events.slice(0, FIRST)).map((event, index) => (
          <li key={event._id} ref={index === FIRST ? firstMore : undefined} tabIndex={index === FIRST ? -1 : undefined} data-asset-event className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5 border-b py-2.5">
            <span className="w-full text-[0.9375rem] text-muted-foreground @min-[640px]:w-44">{wholeDay(locale, event.occurredAt)}</span>
            {" "}
            <span className="min-w-0 flex-1 font-semibold">{t(`OwnEvent_${event.type}`)}</span>
            {" "}
            <span className="ms-auto text-end font-bold">
              <MinorAmount amount={{ minor: event.amountMinor, currency: event.currency }} said={{ t, locale }} />
            </span>
          </li>
        ))}
      </ul>
      {!all && events.length > FIRST && (
        <button type="button" onClick={() => setAll(true)} className={outlineButton}>
          {interpolate(t("OwnHistoryAll"), { n: events.length })}
        </button>
      )}
    </>
  );
}
