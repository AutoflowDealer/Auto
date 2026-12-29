import { useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { outlineButton } from "@/components/page-kit/styles";
import { useNow } from "@/components/page-kit/When";
import { NativeSelect } from "@/components/tasks/TaskFields";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { emailLine, emailOf, hasLostRole, nameOf, roleOf, SORTS, sorted, type Me, type Person, type Sort } from "./teamFacts";
import { Face, useLastUse } from "./TeamParts";

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";
const lookedUp = (text: string) => text.trim().toLocaleLowerCase();

/** A point of colour before a state. The words beside it say the same. */
function Dot({ tone }: Readonly<{ tone: "good" | "amber" | "idle" }>) {
  return (
    <span
      aria-hidden
      className={cn("me-2 inline-block size-2.5 rounded-full", {
        "bg-[#2c664c] dark:bg-[#93d3b2]": tone === "good",
        "bg-(--show-amber)": tone === "amber",
        "bg-(--show-idle)": tone === "idle",
      })}
    />
  );
}

function Row({ orgId, me, person, now, said: { t } }: Readonly<{ orgId: string; me: Me; person: Person; now: number; said: Wording }>) {
  const lastUse = useLastUse(now)(person.lastSeenAt);
  const lost = hasLostRole(person);
  const email = emailLine(person, t);
  return (
    <tr className="relative grid grid-cols-1 items-center gap-y-1 border-b hover:bg-(--show-panel) focus-within:bg-(--show-panel) @min-[720px]:table-row">
      <th scope="row" className="min-w-0 pt-3 text-start font-normal @min-[720px]:py-3">
        <Link
          href={`/${orgId}/team/${person._id}`}
          className="flex min-h-11 items-center gap-3 px-1 after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-(--show-accent-text) @min-[640px]:gap-4"
        >
          <Face name={nameOf(person, t)} />
          <span className="min-w-0">
            <span className="block font-extrabold">
              <bdi>{nameOf(person, t)}</bdi>{" "}
              {person.userId === me.userId && <span className="font-medium text-muted-foreground">({t("CrewYou")})</span>}
            </span>
            {email && (
              <span className="block text-[0.9375rem] text-muted-foreground">
                <bdi>{email}</bdi>
              </span>
            )}
          </span>
        </Link>
      </th>
      <td className="col-start-1 min-w-0 ps-[60px] text-[0.9375rem] @min-[640px]:ps-16 @min-[720px]:px-3 @min-[720px]:py-3">
        <span className="block">
          <Dot tone={lastUse.recent ? "good" : "idle"} />
          {lastUse.text}
        </span>
        {person.excludeFromLeadAutoAssignment && <span className="block text-muted-foreground">{t("CrewNoLeads")}</span>}
      </td>
      <td className="col-start-1 min-w-0 pb-3 ps-[60px] text-[0.9375rem] @min-[640px]:ps-16 @min-[720px]:py-3 @min-[720px]:ps-2">
        <span className={cn("flex items-center gap-2", lost ? "font-bold text-(--show-amber-text)" : "text-muted-foreground")}>
          <span className="min-w-0 flex-1">
            {lost && <Dot tone="amber" />}
            <bdi>{roleOf(person, t)}</bdi>
          </span>
          <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground rtl:rotate-180" />
        </span>
      </td>
    </tr>
  );
}

/** Everyone read so far, with ways to narrow and order them. Numbers wait for the whole list. */
export function TeamList({ orgId, me, people, whole, said }: Readonly<{
  orgId: string;
  me: Me;
  people: readonly Person[];
  whole: boolean;
  said: Wording;
}>) {
  const { t, locale } = said;
  const now = useNow();
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Id<"roles"> | null>(null);
  const [sort, setSort] = useState<Sort>("joined");
  const roles = [...new Map(people.map((person) => [person.roleId, roleOf(person, t)]))];
  // The last person of a role may leave while it is chosen.
  const role = roles.some(([id]) => id === picked) ? picked : null;
  const several = people.length > 1;
  // What was typed stops counting when the field goes: nobody could clear it.
  const wanted = several ? lookedUp(search) : "";
  const matches = people.filter(
    (person) =>
      (!role || person.roleId === role) &&
      (!wanted || lookedUp(nameOf(person, t)).includes(wanted) || lookedUp(emailOf(person) ?? "").includes(wanted)),
  );
  const pills = [[null, t("CrewAll")] as const, ...roles];
  const countOf = (id: Id<"roles"> | null) => (id ? people.filter((person) => person.roleId === id).length : people.length);
  return (
    <section aria-label={t("CrewTitle")}>
      {several && (
        <div className="mb-4 flex flex-wrap items-center gap-2.5">
          <input
            type="search"
            aria-label={t("CrewSearch")}
            placeholder={t("CrewSearch")}
            // "auto" reads an empty field as left to right and puts the Arabic hint on the wrong side.
            dir={search ? "auto" : undefined}
            autoComplete="off"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[340px]"
          />
          <div className="@min-[640px]:ms-auto">
            <NativeSelect
              aria-label={t("CrewSort")}
              value={sort}
              onChange={(value) => setSort(SORTS.find((one) => one === value) ?? "joined")}
              options={SORTS.map((one) => [one, t(`CrewSort_${one}`)] as const)}
              className="min-h-11 w-full rounded-full border border-(--show-pill) bg-(--show-page) ps-4 py-1 font-bold focus-visible:outline-2 focus-visible:outline-(--show-accent-text) dark:[color-scheme:dark]"
            />
          </div>
          {roles.length > 1 && (
            <div role="group" aria-label={t("CrewByRole")} className="flex min-w-0 basis-full flex-wrap gap-2">
              {pills.map(([id, label]) => (
                <button
                  key={id ?? "all"}
                  type="button"
                  aria-pressed={role === id}
                  onClick={() => setPicked(id)}
                  className={cn(outlineButton, pressed, "gap-2 px-4")}
                >
                  {/* The space is for whoever hears the name: "Sales 2", not "Sales2". */}
                  {label} {whole && <span className="font-medium opacity-70">{countOf(id)}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {matches.length > 0 && (
        <table aria-label={t("CrewTitle")} className="w-full table-fixed border-t text-start [overflow-wrap:anywhere]">
          <thead className="sr-only @min-[720px]:not-sr-only">
            <tr className="border-b text-start text-sm text-muted-foreground">
              <th scope="col" className="w-[42%] px-1 py-2 text-start">{t("CrewMemberColumn")}</th>
              <th scope="col" className="px-3 py-2 text-start">{t("CrewActivityColumn")}</th>
              <th scope="col" className="w-44 py-2 ps-2 text-start">{t("CrewRole")}</th>
            </tr>
          </thead>
          <tbody>
            {sorted(matches, sort, t, locale).map((person) => (
              <Row key={person._id} orgId={orgId} me={me} person={person} now={now} said={said} />
            ))}
          </tbody>
        </table>
      )}
      <div role="status">
        {matches.length === 0 && <p className="py-5 text-[1.0625rem] font-bold">{t(whole ? "CrewNoMatch" : "CrewNoMatchYet")}</p>}
        {!whole && <p className="py-3 text-muted-foreground">{t("CrewReading")}</p>}
      </div>
      {matches.length === 0 && (
        <button
          type="button"
          onClick={() => {
            setSearch("");
            setPicked(null);
          }}
          className={cn(outlineButton, "px-4")}
        >
          {t("CrewShowAll")}
        </button>
      )}
    </section>
  );
}
