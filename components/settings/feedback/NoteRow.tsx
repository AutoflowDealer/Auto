"use client";
import type { ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatLocalized } from "@/lib/dateLocale";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { SettingsRow } from "../SettingsList";
import { pageNameKey, type Note } from "./noteFacts";

/** The state in words. "Closed" is not "solved": the sender can also close a note, in the phone app. */
function stateOf(note: Note) {
  const closed = note.status === "CLOSED";
  if (note.adminReply) return { tone: "good", key: closed ? "TellAnsweredClosed" : "TellAnswered" } as const;
  return { tone: "quiet", key: closed ? "TellClosed" : "TellOpen" } as const;
}

/** A note the reader sent. Opening it shows what they wrote, the page they were on and the answer. */
export function NoteRow({ note }: Readonly<{ note: Note }>) {
  const { t, locale } = useLanguage();
  const { tone, key } = stateOf(note);
  const rowNote = interpolate(t("TellRowNote"), {
    kind: t(note.type === "BUG" ? "TellProblem" : "TellIdea"),
    date: formatLocalized(note.createdAt, "d MMM yyyy", locale),
  });
  return (
    <SettingsRow name={note.title} note={rowNote} status={{ tone, text: t(key) }}>
      {note.description && (
        <Bubble who={t("TellYou")} mine>
          {note.description}
        </Bubble>
      )}
      {note.url && <SentFrom path={note.url} />}
      {note.adminReply ? (
        <Bubble who={t("TellTeam")} at={note.adminRepliedAt}>
          {note.adminReply}
        </Bubble>
      ) : (
        <p className="text-[0.9375rem] text-muted-foreground">
          {t(note.status === "CLOSED" ? "TellClosedNoAnswer" : "TellNoAnswer")}
        </p>
      )}
    </SettingsRow>
  );
}

function SentFrom({ path }: Readonly<{ path: string }>) {
  const { t } = useLanguage();
  const key = pageNameKey(path);
  return (
    <p className="text-[0.9375rem] text-muted-foreground [overflow-wrap:anywhere]">
      {t("TellFrom")} {key ? <span className="font-semibold">{t(key)}</span> : <bdi dir="ltr">{path}</bdi>}
    </p>
  );
}

function Bubble({ who, at, mine, children }: Readonly<{ who: string; at?: number; mine?: boolean; children: ReactNode }>) {
  const { locale } = useLanguage();
  return (
    <div className={cn("w-fit max-w-[34rem] rounded-[18px] px-4 py-3", mine ? "border" : "bg-(--show-panel)")}>
      <p className="text-[0.9375rem] font-bold">
        {who}
        {at !== undefined && (
          <span className="font-medium text-muted-foreground">
            {" "}
            <time dateTime={new Date(at).toISOString()}>
              <bdi>{formatLocalized(at, "d MMM yyyy", locale)}</bdi> <bdi>{formatLocalized(at, "HH:mm", locale)}</bdi>
            </time>
          </span>
        )}
      </p>
      <p dir="auto" className="whitespace-pre-wrap [overflow-wrap:anywhere]">
        {children}
      </p>
    </div>
  );
}
