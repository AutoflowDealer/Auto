"use client";
import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { daysFromTodayDateInput, todayDateInput } from "@/lib/dateInput";
import { cn } from "@/lib/utils";
import { accountingHref } from "../accountingParts";
import { CostAccessNote } from "../CostAccessNote";
import { ManualReversalWindow, type ReversibleJournalEntry } from "../ManualJournalReversalAction";
import { BackToAccounting, pressable } from "./bits";
import { Entries, type EntryFilter } from "./Entries";
import { Moves, type MoveDates } from "./Moves";
import { Reading } from "./Reading";

/** A journal entry carries what a car cost, so reading one needs both (SCRUM-902). */
const JOURNAL_PERMISSIONS = ["view:finance", "view:cost_price"];

/** The journal: what happened in words, and the debit and credit of an entry once it is opened. */
export function JournalPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Journal key={activeOrgId} orgId={activeOrgId} /> : null;
}

function Journal({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { isLoading, isOwner, hasAllPermissions, canManageFinance } = usePermissions();
  const readsEntries = isOwner || hasAllPermissions(JOURNAL_PERMISSIONS);

  // Held here, so that going to the other list and back keeps what was chosen.
  const [list, setList] = useState<"entries" | "moves">("entries");
  const [filter, setFilter] = useState<EntryFilter>({ periodId: "", accountId: "" });
  const [dates, setDates] = useState<MoveDates>(() => ({ from: daysFromTodayDateInput(-30), to: todayDateInput(), on: false }));

  // The window is held here too: a reload of an entry must not throw away what was typed.
  const [asked, setAsked] = useState<ReversibleJournalEntry | null>(null);
  const freshest = useRef(new Map<string, ReversibleJournalEntry>());
  const seen = useCallback((entry: ReversibleJournalEntry) => void freshest.current.set(entry._id, entry), []);

  return (
    <PageFrame className="space-y-5">
      <BackToAccounting orgId={orgId} said={{ t, locale }} />
      <PageHead
        title={t("Books_journal")}
        note={t("Books_journal_hint")}
        action={
          !isLoading && canManageFinance && (
            <Link prefetch={false} href={accountingHref(orgId, "manual")} className={outlineButton}>
              {t("JourManualLink")}
            </Link>
          )
        }
      />
      {isLoading ? (
        <Reading label={t("Loading")} />
      ) : (
        // Marked around what was read: the role audit must not accept the title as the page.
        <div data-accounting-page="journal" className="space-y-5">
          {readsEntries ? (
            <div role="group" aria-label={t("JourShow")} className="flex flex-wrap gap-2.5">
              <button type="button" aria-pressed={list === "entries"} onClick={() => setList("entries")} className={pressable}>
                {t("JourEntries")}
              </button>
              <button type="button" aria-pressed={list === "moves"} onClick={() => setList("moves")} className={pressable}>
                {t("JourMoves")}
              </button>
            </div>
          ) : (
            <CostAccessNote className={cn(panel, "px-[18px] py-4")}>{t("JourNoCost")}</CostAccessNote>
          )}
          {readsEntries && list === "entries" ? (
            <Entries orgId={orgId} filter={filter} onFilter={setFilter} onAsk={setAsked} onSeen={seen} />
          ) : (
            <Moves orgId={orgId} dates={dates} onDates={setDates} carPurchasesHidden={!readsEntries} />
          )}
        </div>
      )}
      {asked && !isLoading && readsEntries && canManageFinance && (
        <ManualReversalWindow
          key={asked._id}
          entry={asked}
          latest={() => freshest.current.get(asked._id)}
          onClose={() => setAsked(null)}
        />
      )}
    </PageFrame>
  );
}
