"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import { MessageSquarePlus } from "lucide-react";
import { openFeedbackPanel } from "@/components/feedback/feedbackWidgetStore";
import { PAGE_TITLE_ID, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { NoteFilters } from "@/components/settings/feedback/NoteFilters";
import { NoteRow } from "@/components/settings/feedback/NoteRow";
import { matches, type Kind, type State } from "@/components/settings/feedback/noteFacts";
import { SettingsFrame } from "@/components/settings/SettingsFrame";
import { EmptyList, ListBones, SettingsList } from "@/components/settings/SettingsList";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";

export default function FeedbackInboxPage() {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  return (
    <SettingsFrame title={t("DoorFeedback")} failed={t("TellNotesFailed")}>
      {activeOrgId && <Notes key={activeOrgId} orgId={activeOrgId} />}
    </SettingsFrame>
  );
}

/** The reader's own notes. They are read once and filtered here, so "nothing sent" and "nothing like that" stay apart. */
function Notes({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  const notes = useQuery(api.feedback.myList, { orgId });
  const [kind, setKind] = useState<Kind>("ALL");
  const [state, setState] = useState<State>("ALL");

  // An answer with nothing in it will not fill itself in: <SettingsFrame> says so and offers another try.
  if (notes === null) throw new Error("The notes were read without an answer");
  const none = notes?.length === 0;
  const shown = notes?.filter((note) => matches(note, kind, state));
  // The panel that the top bar opens too (components/feedback/FeedbackWidget.tsx).
  const send = (
    <button type="button" onClick={openFeedbackPanel} className={mainButton}>
      {t("TellSend")}
    </button>
  );

  return (
    <>
      <PageHead title={t("DoorFeedback")} note={t("TellNote")} action={none ? undefined : send} />
      {!shown && <ListBones />}
      {none && (
        <EmptyList
          picture={<MessageSquarePlus strokeWidth={1.5} className="size-12 text-muted-foreground" />}
          title={t("TellEmptyTitle")}
          note={t("TellEmptyNote")}
        >
          {send}
        </EmptyList>
      )}
      {shown && !none && (
        <>
          <NoteFilters kind={kind} state={state} onKind={setKind} onState={setState} />
          {shown.length > 0 ? (
            <SettingsList>
              {shown.map((note) => (
                <NoteRow key={note._id} note={note} />
              ))}
            </SettingsList>
          ) : (
            <div className="border-t pt-5">
              <p role="status">{t("TellNoMatch")}</p>
              <button
                type="button"
                onClick={() => {
                  setKind("ALL");
                  setState("ALL");
                  // This button goes away: the keyboard goes on from the title.
                  document.getElementById(PAGE_TITLE_ID)?.focus();
                }}
                className={cn(outlineButton, "mt-3")}
              >
                {t("TellShowAll")}
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
