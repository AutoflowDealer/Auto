import Link from "next/link";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton } from "@/components/page-kit/styles";
import { peopleInWords, roomOf } from "@/components/settings/plan/planFacts";
import { interpolate } from "@/lib/i18n/interpolate";
import { answered, hasLostRole, nameOf, roleOf, type Me, type Person, type SideRead, type Usage } from "./teamFacts";
import { Face } from "./TeamParts";

const FACES = 8;

/** A picture of the first people. The list under it says the same in full, so it is not read out. */
function Faces({ people, t }: Readonly<{ people: readonly Person[]; t: Wording["t"] }>) {
  return (
    <div aria-hidden className="mt-6 flex flex-wrap gap-x-4 gap-y-4">
      {people.slice(0, FACES).map((person) => (
        <div key={person._id} className="w-[84px] text-center text-sm leading-snug">
          <Face name={nameOf(person, t)} className="mx-auto mb-1" />
          <bdi className="block truncate">{nameOf(person, t).split(" ")[0]}</bdi>
          <span className="block truncate text-muted-foreground">{roleOf(person, t)}</span>
        </div>
      ))}
    </div>
  );
}

/** What is true about the team now. Shown only once everyone was read: each sentence here counts people. */
export function TeamNow({ orgId, me, manage, people, seats, said, onAdd }: Readonly<{
  orgId: string;
  me: Me;
  manage: boolean;
  people: readonly Person[];
  seats: SideRead<Usage>;
  said: Wording;
  onAdd: () => void;
}>) {
  const { t } = said;
  const usage = answered(seats);
  const room = usage ? roomOf(usage.memberCount, usage.maxUsers) : null;
  const full = room === "full" || room === "over";
  const lost = people.filter(hasLostRole).length;
  const alone = people.length === 1 && people[0].userId === me.userId;
  const fullWords = usage && full && { text: t(room === "over" ? "CrewOver" : "CrewFull"), people: peopleInWords(said, usage.maxUsers) };

  if (alone && !fullWords && !lost)
    return (
      <StatusPanel id="team-now" sentence={t("CrewAlone")}>
        <p className="max-w-prose text-[1.0625rem]">{t(manage ? "CrewAloneNote" : "CrewAloneView")}</p>
        {manage && (
          <button type="button" aria-haspopup="dialog" onClick={onAdd} className={`${mainButton} mt-5`}>
            {t("CrewAddFirst")}
          </button>
        )}
      </StatusPanel>
    );

  const sentence = lost
    ? counted(said, "CrewRoleGone", lost)
    : (fullWords && fullWords.text) || t("CrewCount");
  const notes: string[] = [];
  if (lost) notes.push(t("CrewRoleGoneFirst"));
  if (lost && fullWords) notes.push(interpolate(fullWords.text, { people: fullWords.people }).replace(/[[\]]/g, ""));
  if (fullWords) notes.push(t(me.isSystemOwnerRole ? "CrewFullOwner" : "CrewFullAsk"));
  // Below zero the plan has no limit, and then nothing is said about room.
  if (usage && !full && usage.maxUsers >= 0)
    notes.push(interpolate(t("CrewRoom"), { people: peopleInWords(said, usage.maxUsers - usage.memberCount) }));

  return (
    <StatusPanel
      id="team-now"
      sentence={sentence}
      values={{ people: fullWords ? fullWords.people : counted(said, "CrewPeople", people.length) }}
    >
      <div className="space-y-1 text-[1.0625rem]">
        {notes.map((note) => (
          <p key={note} className="max-w-prose">
            {note}
          </p>
        ))}
      </div>
      {fullWords && me.isSystemOwnerRole && (
        <Link href={`/${orgId}/settings/billing`} className={`${mainButton} mt-5`}>
          {t("CrewBigger")}
        </Link>
      )}
      <Faces people={people} t={t} />
    </StatusPanel>
  );
}
