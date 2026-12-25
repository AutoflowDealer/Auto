"use client";
import { useState, type ReactNode } from "react";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { interpolate } from "@/lib/i18n/interpolate";
import { ReadyListButton } from "./ReadyListButton";
import { SectionHead } from "./SectionHead";
import { MoveDialog, NameDialog, SettingsDialog } from "./SettingsDialog";
import { EmptyList, ListBones, RowActions, SettingsList, SettingsRow } from "./SettingsList";
import { ShowHideButton } from "./ShowHideButton";
import { inText } from "./settingsChange";

/** One name of a list, as this page shows it. */
export type NameRow<Id extends string> = { id: Id; name: string; isActive: boolean };

/** What the page says about its own list. The rest is the same on all of them. */
export type NamesWords = Readonly<{
  title: string;
  note: string;
  add: string;
  addTitle: string;
  label: string;
  /** Under the title of the add dialog, such as an example. */
  addNote?: string;
  renameTitle: string;
  renameNote: string;
  /** Said in the open row of a hidden name. */
  hiddenNow: string;
  emptyTitle: string;
  emptyNote: string;
  useReady: string;
}>;

/** What the server can do with the list. */
export type NamesChanges<Id extends string> = Readonly<{
  seed: () => Promise<unknown>;
  add: (name: string) => Promise<unknown>;
  rename: (id: Id, name: string) => Promise<unknown>;
  setActive: (id: Id, isActive: boolean) => Promise<unknown>;
  remove: (id: Id) => Promise<unknown>;
  /** Left out for a list whose order the server does not keep. */
  reorder?: (ordered: Id[]) => Promise<unknown>;
}>;

type Asking<Id extends string> = { what: "add" } | { what: "name" | "move" | "hide" | "delete"; row: NameRow<Id> };

/** A settings page that is one list of names: add, rename, move, hide, delete. It sits in a <SettingsFrame>. */
export function NamesPage<Id extends string>({ rows, words, changes, hideNote, deleteNote, picture, notice, sectionId }: Readonly<{
  /** Undefined while loading. */
  rows: readonly NameRow<Id>[] | undefined;
  words: NamesWords;
  changes: NamesChanges<Id>;
  /** What hiding or deleting this row does, and what stays as it was. */
  hideNote: (row: NameRow<Id>) => string;
  deleteNote: (row: NameRow<Id>) => string;
  /** For the empty page. */
  picture: ReactNode;
  /** Something to know before reading the list. */
  notice?: ReactNode;
  /** For a list that is one part of its page: its title is then a smaller one, with this id. */
  sectionId?: string;
}>) {
  const [asking, setAsking] = useState<Asking<Id> | null>(null);
  const add = () => setAsking({ what: "add" });
  const isEmpty = rows?.length === 0;
  const addButton = (look: string) => (
    <button type="button" onClick={add} className={look}>
      {words.add}
    </button>
  );
  return (
    <>
      {sectionId ? (
        <SectionHead id={sectionId} title={words.title} note={words.note} action={rows && !isEmpty ? addButton(outlineButton) : undefined} />
      ) : (
        <PageHead title={words.title} note={words.note} action={rows && !isEmpty ? addButton(mainButton) : undefined} />
      )}
      {!rows && <ListBones />}
      {isEmpty && (
        <EmptyList picture={picture} title={words.emptyTitle} note={words.emptyNote}>
          <ReadyListButton onUse={changes.seed}>{words.useReady}</ReadyListButton>
          {addButton(outlineButton)}
        </EmptyList>
      )}
      {!isEmpty && rows && (
        <>
          {notice}
          <SettingsList>
            {rows.map((row) => (
              <Row key={row.id} row={row} words={words} changes={changes} canMove={rows.length > 1} onAsk={(what) => setAsking({ what, row })} />
            ))}
          </SettingsList>
        </>
      )}
      {/* Last in every state, so a dialog stays when the first name turns an empty page into a list. */}
      {rows && asking && (
        <Dialog
          asking={asking}
          rows={rows}
          words={words}
          changes={changes}
          hideNote={hideNote}
          deleteNote={deleteNote}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}

function Row<Id extends string>({ row, words, changes, canMove, onAsk }: Readonly<{
  row: NameRow<Id>;
  words: NamesWords;
  changes: NamesChanges<Id>;
  canMove: boolean;
  onAsk: (what: "name" | "move" | "hide" | "delete") => void;
}>) {
  const { t } = useLanguage();
  const button = (what: "name" | "move" | "delete", word: string) => (
    <button type="button" onClick={() => onAsk(what)} className={outlineButton}>
      {word}
    </button>
  );
  return (
    <SettingsRow
      name={row.name}
      status={row.isActive ? { tone: "good", text: t("SetListShown") } : { tone: "quiet", text: t("SetListHidden") }}
    >
      {!row.isActive && <p className="text-muted-foreground">{words.hiddenNow}</p>}
      <RowActions>
        {button("name", t("SetListRename"))}
        {changes.reorder && canMove && button("move", t("SetListMove"))}
        <ShowHideButton name={row.name} shown={row.isActive} onHide={() => onAsk("hide")} onShow={() => changes.setActive(row.id, true)} />
        {button("delete", t("SetListDelete"))}
      </RowActions>
    </SettingsRow>
  );
}

function Dialog<Id extends string>({ asking, rows, words, changes, hideNote, deleteNote, onClose }: Readonly<{
  asking: Asking<Id>;
  rows: readonly NameRow<Id>[];
  words: NamesWords;
  changes: NamesChanges<Id>;
  hideNote: (row: NameRow<Id>) => string;
  deleteNote: (row: NameRow<Id>) => string;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  const said = (sentence: string, name: string) => interpolate(sentence, { name: inText(name) });

  if (asking.what === "add")
    return (
      <NameDialog
        title={words.addTitle}
        label={words.label}
        note={words.addNote}
        ok={words.add}
        taken={rows.map((row) => row.name)}
        onSave={async (name) => {
          await changes.add(name);
          return said(t("SetListAdded"), name);
        }}
        onClose={onClose}
      />
    );

  // A row a colleague deleted meanwhile keeps its dialog: saving gets the server's refusal, said there.
  const row = rows.find((one) => one.id === asking.row.id) ?? asking.row;
  const { id, name } = row;
  switch (asking.what) {
    case "name":
      return (
        <NameDialog
          title={words.renameTitle}
          name={name}
          note={words.renameNote}
          label={t("SetListNewName")}
          ok={t("SetListRenameOk")}
          taken={rows.filter((one) => one.id !== id).map((one) => one.name)}
          onSave={async (next) => {
            await changes.rename(id, next);
            return said(t("SetListRenamed"), next);
          }}
          onClose={onClose}
        />
      );
    case "move":
      return changes.reorder ? <MoveDialog rows={rows} id={id} onMove={changes.reorder} onClose={onClose} /> : null;
    case "hide":
      return (
        <SettingsDialog
          title={t("SetListHideTitle")}
          name={name}
          note={hideNote(row)}
          ok={t("SetListHide")}
          onSave={async () => {
            await changes.setActive(id, false);
            return said(t("SetListHid"), name);
          }}
          onClose={onClose}
        />
      );
    case "delete":
      return (
        <SettingsDialog
          title={t("SetListDeleteTitle")}
          name={name}
          note={deleteNote(row)}
          ok={t("SetListDelete")}
          onSave={async () => {
            await changes.remove(id);
            return said(t("SetListDeleted"), name);
          }}
          onClose={onClose}
        />
      );
  }
}
