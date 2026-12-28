import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton } from "@/components/page-kit/styles";
import { hasLostRole, nameOf, roleOf, shortNameOf, type Me, type Person } from "./teamFacts";
import { Face } from "./TeamParts";

const FACES = 8;

/** A picture of the first people. The list under it says the same in full, so it is not read out. */
function Faces({ people, t }: Readonly<{ people: readonly Person[]; t: Wording["t"] }>) {
  return (
    <div aria-hidden className="mt-6 flex flex-wrap gap-x-4 gap-y-4">
      {people.slice(0, FACES).map((person) => (
        <div key={person._id} className="w-[84px] text-center text-sm leading-snug">
          <Face name={nameOf(person, t)} className="mx-auto mb-1" />
          <bdi className="block">{shortNameOf(person, t)}</bdi>
          <span className="block text-muted-foreground">{roleOf(person, t)}</span>
        </div>
      ))}
    </div>
  );
}

/** What is true about the team now. Shown only once everyone was read: each sentence here counts people. */
export function TeamNow({ me, manage, people, said, onAdd }: Readonly<{
  me: Me;
  manage: boolean;
  people: readonly Person[];
  said: Wording;
  onAdd: () => void;
}>) {
  const { t } = said;
  const lost = people.filter(hasLostRole).length;
  const alone = people.length === 1 && people[0].userId === me.userId;

  if (alone && !lost)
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

  return (
    <StatusPanel
      id="team-now"
      sentence={lost ? counted(said, "CrewRoleGone", lost) : t("CrewCount")}
      values={{ people: counted(said, "CrewPeople", people.length) }}
    >
      {lost > 0 && <p className="max-w-prose text-[1.0625rem]">{t("CrewRoleGoneFirst")}</p>}
      <Faces people={people} t={t} />
    </StatusPanel>
  );
}
