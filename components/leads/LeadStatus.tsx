import Link from "next/link";
import { PersonShape } from "@/components/page-kit/CarShape";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { counted } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { toneOf } from "./LeadRow";
import { howLong, isolated, listHeadline, waitText, type Lead, type Place } from "./leadView";
import type { LeadQueue } from "./useLeadQueue";

/** People drawn on one lane. The rest are in the list under it. */
const DRAWN = 6;
const LANES = ["waiting", "first", "quiet", "moving"] as const satisfies readonly Place[];

export const LIST_ID = "lead-list";

/** One line of people: who they are and since when. A phone draws only the line that needs something first. */
function Lane({ place, leads, q, leading }: Readonly<{ place: Place; leads: readonly Lead[]; q: LeadQueue; leading: boolean }>) {
  const { orgId, said } = q.page;
  const { t, now } = said;
  const people = counted(said, "ProspectPeople", leads.length);
  const since = (lead: Lead) => {
    const wait = q.waits.get(lead.id);
    return wait ? waitText(said, wait, now) : howLong(said, place === "first" ? lead.addedAt : lead.workedAt, now);
  };
  return (
    <li className="grid items-center gap-x-6 gap-y-3 border-t py-4 @min-[760px]:grid-cols-[10rem_minmax(0,1fr)]">
      <p className="flex flex-wrap items-baseline gap-x-2 @min-[760px]:block">
        <b className="text-[1.1875rem] font-extrabold">{t(`ProspectLane_${place}`)}</b>
        <span className="text-muted-foreground @min-[760px]:block">
          {q.allRead ? people : interpolate(t("ProspectAtLeast"), { time: people })}
        </span>
      </p>
      <ul className={cn("flex flex-wrap gap-x-2 gap-y-3", !leading && "@max-[640px]:hidden")}>
        {leads.slice(0, DRAWN).map((lead) => (
          <li key={lead.id} className="w-[5.75rem] min-w-0 text-center text-sm leading-[1.4]">
            <Link
              prefetch={false}
              href={`/${orgId}/leads/${lead.id}`}
              className="block rounded-lg px-1 py-1 [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
            >
              <span className="mx-auto mb-1 block w-[22px]">
                <PersonShape tone={toneOf(place)} />
              </span>
              <bdi className="line-clamp-2 font-bold">{lead.name || t("UnknownCustomer")}</bdi>
              <span className="block text-muted-foreground">{since(lead)}</span>
            </Link>
          </li>
        ))}
        {leads.length > DRAWN && <li className="self-center px-2 text-sm text-muted-foreground">{counted(said, "ProspectAndMore", leads.length - DRAWN)}</li>}
      </ul>
    </li>
  );
}

/** Whose turn it is, how many need something, and the one thing to start with. */
export function LeadStatus({ q }: Readonly<{ q: LeadQueue }>) {
  const { page, reads, waits, groups, allRead } = q;
  const { orgId, access, said } = page;
  const { t, now } = said;
  const [longestId, wait] = [...waits].sort((a, b) => a[1].since - b[1].since)[0] ?? [];
  const longest = wait && { wait, lead: q.open.find(({ id }) => id === longestId) };
  const { main, sentence, values, turn, calm, unsure } = listHeadline(said, now, {
    waiting: reads.waiting.state === "ready" ? { count: waits.size, complete: reads.waiting.data.complete } : null,
    longest,
    quiet: reads.quiet.state === "ready" ? reads.quiet.data : null,
    first: groups.first.length,
    allRead,
    open: q.open.length,
    me: access.me,
  });
  const lead = longest?.lead;
  const [first] = groups.first;
  const nobody = groups.quiet.filter((one) => !one.seller);
  const nameOf = (one: Lead) => isolated(one.name || t("UnknownCustomer"));

  function showQuiet() {
    q.clear();
    q.setShow("quiet");
    document.getElementById(LIST_ID)?.focus();
  }
  function retry() {
    for (const read of [reads.waiting, reads.quiet]) if (read.state === "failed") read.retry();
  }

  return (
    <StatusPanel id="lead-status" turn={turn} calm={calm} sentence={sentence} values={values}>
      {unsure && <p className="-mt-1 mb-4 font-bold text-(--show-amber-text)">{unsure}</p>}
      <div className="mb-6 flex flex-wrap gap-2.5 empty:hidden">
        {main === "reply" &&
          longestId &&
          (lead && access.edit ? (
            <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "chat", lead })} className={mainButton}>
              {interpolate(t("ProspectReplyTo"), { name: nameOf(lead) })}
            </button>
          ) : (
            <Link prefetch={false} href={`/${orgId}/leads/${longestId}`} className={mainButton}>
              {t("ProspectOpenLongest")}
            </Link>
          ))}
        {main === "first" && first && (
          <Link prefetch={false} href={`/${orgId}/leads/${first.id}`} className={mainButton}>
            {interpolate(t("ProspectStartWith"), { name: nameOf(first) })}
          </Link>
        )}
        {main === "quiet" && (
          <button type="button" onClick={showQuiet} className={mainButton}>
            {t("ProspectShowQuiet")}
          </button>
        )}
        {main === "retry" && (
          <button type="button" onClick={retry} className={mainButton}>
            {t("WorkRetry")}
          </button>
        )}
        {main === "more" && (
          <button type="button" disabled={q.status !== "CanLoadMore"} onClick={q.loadMore} className={mainButton}>
            {t("ProspectReadOn")}
          </button>
        )}
        {main !== "retry" && unsure && reads.waiting.state === "failed" && (
          <button type="button" onClick={retry} className={outlineButton}>
            {t("ProspectRetryMessages")}
          </button>
        )}
        {main === "quiet" && access.edit && access.people && nobody.length > 0 && (
          <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "give", leads: nobody })} className={outlineButton}>
            {counted(said, "ProspectShare", nobody.length)}
          </button>
        )}
      </div>
      <ul className="-mb-4">
        {LANES.filter((place) => groups[place].length > 0).map((place, index) => (
          <Lane key={place} place={place} leads={groups[place]} q={q} leading={index === 0 && place !== "moving"} />
        ))}
      </ul>
    </StatusPanel>
  );
}
