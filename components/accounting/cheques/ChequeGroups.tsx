import { useState } from "react";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { ListTools } from "../page/parts";
import { todayKey } from "../page/said";
import { ChequeRow, type ChequeShared } from "./ChequeRow";
import {
  GROUPS, isIn, isWanted, LIST_OF, readThrough, sumText, type ChequeList, type ChequeRow as Cheque, type Group, type Lists,
} from "./chequesView";

type Ready = Extract<ChequeList, { state: "ready" }>;
type Shown = Readonly<{
  group: Group;
  list: Exclude<ChequeList, Ready> | null;
  /** Its cheques that were read. */
  cheques: readonly Cheque[];
  /** Whether those are all of them. */
  whole: boolean;
  /** Reads more of its list, on the group that the unread ones would join. */
  more?: Pick<Ready, "reading" | "loadMore">;
}>;

/** What each group has to show, or null for one with nothing in it. The held list speaks for itself in the panel. */
function shownGroup(group: Group, lists: Lists, { said }: ChequeShared): Shown | null {
  const list = lists[LIST_OF[group]];
  if (list.state !== "ready") return LIST_OF[group] === "HELD" ? null : { group, list, cheques: [], whole: false };
  const dueWhole = readThrough(list, todayKey(said.today), said.today);
  const cheques = list.rows.filter((cheque) => isIn(group, cheque, said.today));
  const whole = group === "due" ? dueWhole : !list.more;
  // Unread held cheques are dated after the last one that was read: today's while today is not finished, then later ones.
  const holdsMore = list.more && (group === "due" ? !dueWhole : group !== "next" || dueWhole);
  if (cheques.length === 0 && !holdsMore) return null;
  return { group, list: null, cheques, whole, more: holdsMore ? list : undefined };
}

function GroupSection({ shown, typed, ...shared }: ChequeShared & Readonly<{ shown: Shown; typed: string }>) {
  const { said } = shared;
  const { t } = said;
  const { group, list, cheques, whole, more } = shown;
  const wanted = cheques.filter((cheque) => isWanted(said, cheque, typed));
  return (
    <section aria-labelledby={`cheques-${group}`}>
      <div className="mb-2.5 flex flex-wrap items-baseline gap-x-3">
        <h2 id={`cheques-${group}`} className="text-[1.1875rem] font-extrabold leading-snug">
          {t(`ChequesGroup_${group}`)}
        </h2>
        {/* The sum of the group, so it is not said over a part of it that a search kept. */}
        {!typed.trim() && cheques.length > 0 && <p className="text-muted-foreground">{sumText(said, cheques, whole)}</p>}
      </div>
      {list?.state === "loading" && (
        <div role="status">
          <span className="sr-only">{t(`ChequesGroupReading_${group}`)}</span>
          <div aria-hidden className={cn(skeletonBar, "h-5 w-3/5")} />
        </div>
      )}
      {list?.state === "failed" && (
        <div role="alert" className={cn(panel, "px-[18px] py-[22px]")}>
          <p className="font-bold">{t(`ChequesGroupFailed_${group}`)}</p>
          <button type="button" onClick={list.retry} className={cn(outlineButton, "mt-3")}>
            {t("WorkRetry")}
          </button>
        </div>
      )}
      {wanted.length > 0 && (
        <ClosedRows>
          {wanted.map((cheque) => (
            <ChequeRow key={cheque._id} cheque={cheque} {...shared} />
          ))}
        </ClosedRows>
      )}
      {more && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="text-[0.9375rem] text-muted-foreground">{t("ChequesMore")}</p>
          <button
            type="button"
            disabled={more.reading}
            aria-label={`${t("LoadMore")}: ${t(`ChequesGroup_${group}`)}`}
            onClick={more.loadMore}
            className={cn(outlineButton, "disabled:opacity-60")}
          >
            {t(more.reading ? "Loading" : "LoadMore")}
          </button>
        </div>
      )}
    </section>
  );
}

/** The cheques that need somebody, by where they are, as the buttons and the search keep them. */
export function ChequeGroups({ lists, ...shared }: ChequeShared & Readonly<{ lists: Lists }>) {
  const { said } = shared;
  const { t } = said;
  const [typed, setTyped] = useState("");
  // Once somebody searched, the field stays: a cheque that leaves its list must not take it away with their words in it.
  const [searched, setSearched] = useState(false);
  const [show, setShow] = useState<Group | "all">("all");
  const groups = GROUPS.map((group) => shownGroup(group, lists, shared)).filter((shown) => shown !== null);
  // A group that has emptied takes its button with it, and so must not keep the others hidden.
  const kept = groups.length > 1 && groups.some(({ group }) => group === show) ? show : "all";
  const inView = groups.filter(({ group }) => kept === "all" || group === kept);
  const read = inView.flatMap(({ cheques }) => cheques);
  const searching = typed.trim() !== "";
  const found = read.some((cheque) => isWanted(said, cheque, typed));
  // A list that failed or is still being read was not searched either.
  const partly = inView.some(({ list, more }) => list !== null || more) || (kept === "all" && lists.HELD.state !== "ready");
  if (groups.length === 0 && !typed) return null;
  return (
    <div className="space-y-6">
      {(groups.length > 1 || read.length > 1 || searched) && (
        <ListTools
          search={t("ChequesSearch")}
          typed={typed}
          onType={(next) => {
            setSearched(true);
            setTyped(next);
          }}
          filter={t("ChequesFilter")}
          shows={groups.length > 1 ? (["all", ...groups.map(({ group }) => group)] as const).map((one) => ({ show: one, words: t(`ChequesShow_${one}`) })) : []}
          show={kept}
          onShow={setShow}
          said={said}
        />
      )}
      <div role="status" className="empty:hidden">
        {searching && !found && <p>{t("ChequesNoMatch")}</p>}
        {searching && partly && <p className="text-muted-foreground">{t("ChequesSearchPart")}</p>}
      </div>
      {inView
        .filter(({ cheques, list, more }) => !searching || list || more || cheques.some((cheque) => isWanted(said, cheque, typed)))
        .map((shown) => (
          <GroupSection key={shown.group} shown={shown} typed={typed} {...shared} />
        ))}
    </div>
  );
}
