"use client";
import { useId, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

type OrgId = Id<"organizations">;
type Person = NonNullable<FunctionReturnType<typeof api.directMessages.getOrgMembers>[number]>;

/** Shown at once. With more than these, a name can be typed or all of them shown. */
const SHOWN_PEOPLE = 8;
const personRow =
  "flex min-h-11 w-full items-center gap-3 rounded-xl bg-(--show-panel) px-3.5 py-2 text-start leading-snug [overflow-wrap:anywhere]";

/** The email is there only when nothing else tells this person from another one. */
function PersonText({ person, twin }: { person: Person; twin: boolean }) {
  return (
    <span className="min-w-0 flex-1">
      <bdi className="block font-bold">{person.name}</bdi>
      {person.roleName && <bdi className="block text-sm text-muted-foreground">{person.roleName}</bdi>}
      {twin && <bdi className="block text-sm text-muted-foreground">{person.email}</bdi>}
</span>
  );
}

/** The team without this person: pressing one starts a chat, ticking several makes a group. */
function People({ orgId, chosen, busy, onPress }: Readonly<{
  orgId: OrgId;
  /** For a group. Without it a press is the whole answer. */
  chosen?: readonly Id<"users">[];
  busy?: boolean;
  onPress: (id: Id<"users">) => void;
}>) {
  const { t } = useLanguage();
  const people = useQuery(api.directMessages.getOrgMembers, { orgId })?.flatMap((person) => (person ? [person] : []));
  const [words, setWords] = useState("");
  const [whole, setWhole] = useState(false);
  if (!people) return <p role="status">{t("Loading")}</p>;
  if (people.length === 0) return <p>{t("TalkNobody")}</p>;
  const term = words.trim().toLocaleLowerCase();
  const matching = people.filter(
    ({ name, email }) => !term || name.toLocaleLowerCase().includes(term) || email.toLocaleLowerCase().includes(term),
  );
  const hasTwin = ({ _id, name, roleName }: Person) =>
    people.some((other) => other._id !== _id && other.name === name && other.roleName === roleName);
  const others = matching.filter(({ _id }) => !chosen?.includes(_id));
  // Those already in the group stay in view, whatever is typed.
  const shown = [
    ...people.filter(({ _id }) => chosen?.includes(_id)),
    ...(whole ? others : others.slice(0, SHOWN_PEOPLE)),
  ];
  return (
    <div className="space-y-2">
      {people.length > SHOWN_PEOPLE && (
        <input
          type="search"
          dir="auto"
          aria-label={t("TalkFindPerson")}
          placeholder={t("TalkFindPerson")}
          value={words}
          onChange={(event) => setWords(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
          className="min-h-11 w-full rounded-xl border border-input bg-(--show-page) px-3.5 py-2 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
        />
      )}
      <p role="status" className="text-muted-foreground">
        {matching.length === 0 && t("TalkNoPerson")}
      </p>
      <ul className="grid gap-1.5">
        {shown.map((person) => (
          <li key={person._id}>
            {chosen ? (
              <label className={cn(personRow, "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-(--show-accent-text)")}>
                <input
                  type="checkbox"
                  checked={chosen.includes(person._id)}
                  onChange={() => onPress(person._id)}
                  className="size-5 shrink-0 accent-(--show-button)"
                />
                <PersonText person={person} twin={hasTwin(person)} />
              </label>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => onPress(person._id)}
                className={cn(personRow, "hover:bg-accent focus-visible:outline-2 focus-visible:outline-(--show-accent-text)")}
              >
                <PersonText person={person} twin={hasTwin(person)} />
              </button>
            )}
          </li>
        ))}
      </ul>
      {!whole && others.length > SHOWN_PEOPLE && (
        <button type="button" onClick={() => setWhole(true)} className={cn(outlineButton, "w-full")}>
          {t("TalkMore")}
        </button>
      )}
    </div>
  );
}

type Props = Readonly<{
  orgId: OrgId;
  onClose: () => void;
  onConversationCreated: (id: Id<"dmConversations">) => void;
}>;

/** Runs `make`, opens what it made, and says when it was not saved. */
function useStart({ onClose, onConversationCreated }: Pick<Props, "onClose" | "onConversationCreated">) {
  const { t } = useLanguage();
  return async (make: () => Promise<Id<"dmConversations">>): Promise<boolean> => {
    try {
      const id = await make();
      onClose();
      onConversationCreated(id);
      return true;
    } catch (error) {
      toast.error(getCodedErrorMessage(error, t) ?? t("WorkSaveFailed"));
      return false;
    }
  };
}

function ChatDialog(props: Props) {
  const { orgId, onClose } = props;
  const { t } = useLanguage();
  const start = useStart(props);
  const getOrCreateDm = useMutation(api.directMessages.getOrCreateDm);
  const [busy, setBusy] = useState(false);
  async function talkTo(otherUserId: Id<"users">) {
    setBusy(true);
    if (!(await start(() => getOrCreateDm({ orgId, otherUserId })))) setBusy(false);
  }
  return (
    <WorkDialog title={t("TalkWithWhom")} onClose={onClose}>
      <LoadBoundary failed={t("TalkPeopleFailed")}>
        <People orgId={orgId} busy={busy} onPress={talkTo} />
      </LoadBoundary>
    </WorkDialog>
  );
}

function GroupDialog(props: Props) {
  const { orgId, onClose } = props;
  const { t } = useLanguage();
  const start = useStart(props);
  const createGroup = useMutation(api.directMessages.createGroup);
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<Id<"users">[]>([]);
  const [tried, setTried] = useState(false);
  const problem = useId();
  const tooFew = chosen.length < 2;
  async function submit() {
    setTried(true);
    if (!name.trim() || tooFew) return false;
    return start(() => createGroup({ orgId, name: name.trim(), memberIds: chosen }));
  }
  return (
    <WorkDialog title={t("TalkNewGroup")} ok={t("TalkMakeGroup")} onSubmit={submit} onClose={onClose}>
      <TextField
        wide
        label={t("TalkGroupName")}
        value={name}
        onChange={setName}
        error={tried && !name.trim() ? t("TalkNeedName") : undefined}
      />
      <fieldset aria-describedby={problem} className="min-w-0 sm:col-span-full">
        <legend className="mb-1.5 font-bold">{t("TalkGroupWho")}</legend>
        <p id={problem} className={cn("mb-1.5 text-[0.9375rem]", tried && tooFew ? "font-bold text-(--show-accent-text)" : "text-muted-foreground")}>
          {t(tried && tooFew ? "TalkNeedTwo" : "TalkGroupNote")}
        </p>
        <LoadBoundary failed={t("TalkPeopleFailed")}>
          <People
            orgId={orgId}
            chosen={chosen}
            onPress={(id) => setChosen((now) => (now.includes(id) ? now.filter((one) => one !== id) : [...now, id]))}
          />
        </LoadBoundary>
      </fieldset>
    </WorkDialog>
  );
}

export function NewConversationDialog({ mode, ...props }: Props & Readonly<{ mode: "dm" | "group" }>) {
  return mode === "dm" ? <ChatDialog {...props} /> : <GroupDialog {...props} />;
}
