import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { PersonShape } from "@/components/page-kit/CarShape";
import { outlineButton } from "@/components/page-kit/styles";
import { counted } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { leadSource } from "./leadDisplay";
import { howLong, isolated, placeOf, quietDays, waitText, type Lead, type Place, type Wait } from "./leadView";
import type { LeadSaid } from "./useLeadReads";

type Waits = ReadonlyMap<string, Wait>;
const TONES = { waiting: "accent", first: "accent", quiet: "amber", moving: "idle" } as const satisfies Record<Place, string>;
const TEXTS: Record<Place, string> = {
  waiting: "text-(--show-accent-text)",
  first: "text-(--show-accent-text)",
  quiet: "text-(--show-amber-text)",
  moving: "text-muted-foreground",
};
export const toneOf = (place: Place) => TONES[place];

/** Where an open lead stands now, in a few words. */
export function nowText(said: LeadSaid, lead: Lead, waits: Waits): string {
  const { t, now } = said;
  const wait = waits.get(lead.id);
  const place = placeOf(lead, waits, now);
  if (wait) return interpolate(t("ProspectNowWaiting"), { time: waitText(said, wait, now) });
  if (place === "quiet") return interpolate(t("ProspectNowQuiet"), { days: counted(said, "ProspectDays", quietDays(lead, now)) });
  if (place === "first") return interpolate(t("ProspectNowFirst"), { time: howLong(said, lead.addedAt, now) });
  return interpolate(t("ProspectNowMoving"), { time: howLong(said, lead.workedAt, now) });
}

/** The car they asked about and how they reached us. */
export function AskedAbout({ lead, said }: Readonly<{ lead: Lead; said: LeadSaid }>) {
  const from = leadSource(lead.source, said.locale);
  return (
    <>
      <bdi>{lead.car?.name ?? said.t("ProspectNoCar")}</bdi>
      {from && <> · <bdi>{from}</bdi></>}
    </>
  );
}

type RowProps = Readonly<{
  lead: Lead;
  said: LeadSaid;
  orgId: string;
  highlighted?: boolean;
  /** Present while several are being chosen. */
  mark?: { on: boolean; toggle: () => void };
}>;

const highlight = "outline-2 outline-offset-2 outline-(--show-amber)";

function Mark({ lead, said: { t }, mark }: Pick<RowProps, "lead" | "said" | "mark">) {
  if (!mark) return null;
  return (
    <label className="relative z-10 grid size-11 shrink-0 cursor-pointer place-items-center">
      <input
        type="checkbox"
        checked={mark.on}
        onChange={mark.toggle}
        aria-label={interpolate(t("ProspectPick"), { name: lead.name || t("UnknownCustomer") })}
        className="size-5 accent-(--show-accent) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text)"
      />
    </label>
  );
}

/** The name opens the lead, and the whole row is its target. */
function NameLink({ lead, said, orgId }: Pick<RowProps, "lead" | "said" | "orgId">) {
  return (
    <Link
      prefetch={false}
      href={`/${orgId}/leads/${lead.id}`}
      className="font-bold after:absolute after:inset-0 after:rounded-lg hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-(--show-accent-text)"
    >
      <bdi>{lead.name || said.t("UnknownCustomer")}</bdi>
    </Link>
  );
}

function Seller({ lead, said }: Pick<RowProps, "lead" | "said">) {
  return lead.seller ? (
    <bdi>{lead.seller.name || said.t("Unknown")}</bdi>
  ) : (
    <span className="text-(--show-accent-text)">{said.t("ProspectNobody")}</span>
  );
}

export function LeadRow({ lead, said, orgId, waits, highlighted, mark }: RowProps & Readonly<{ waits: Waits }>) {
  const place = placeOf(lead, waits, said.now);
  return (
    <li id={`row-${lead.id}`} className={cn("relative flex items-center gap-2 border-b py-3 [overflow-wrap:anywhere]", highlighted && highlight)}>
      <Mark lead={lead} said={said} mark={mark} />
      <span className="w-11 shrink-0 @max-[520px]:hidden">
        <span className="mx-auto block w-[18px]">
          <PersonShape tone={toneOf(place)} />
        </span>
      </span>
      <div className="grid min-w-0 flex-1 items-center gap-x-4 gap-y-0.5 @min-[640px]:grid-cols-[minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,0.6fr)]">
        <div className="min-w-0">
          <NameLink lead={lead} said={said} orgId={orgId} />
          <p className="text-sm text-muted-foreground">
            <AskedAbout lead={lead} said={said} />
          </p>
        </div>
        <div className="min-w-0">
          <p className={cn("font-bold @max-[640px]:text-[0.9375rem]", TEXTS[place])}>{nowText(said, lead, waits)}</p>
          <p className="text-sm text-muted-foreground">
            {said.stageName(lead.stage)}
            <span className="@min-[640px]:hidden">
              {" · "}
              <Seller lead={lead} said={said} />
            </span>
          </p>
        </div>
        <p className="min-w-0 @max-[640px]:hidden">
          <Seller lead={lead} said={said} />
        </p>
      </div>
      <ChevronLeft aria-hidden className="size-5 shrink-0 text-muted-foreground ltr:rotate-180" />
    </li>
  );
}

/** One lead on the board. Its button is the way to another stage, with a mouse, a finger or a keyboard. */
export function LeadCard({ lead, said, orgId, waits, highlighted, mark, onMove }: RowProps & Readonly<{ waits: Waits; onMove?: () => void }>) {
  const { t } = said;
  const place = placeOf(lead, waits, said.now);
  return (
    <li
      id={`row-${lead.id}`}
      className={cn("relative rounded-[14px] bg-(--show-page) p-3.5 [overflow-wrap:anywhere]", highlighted && highlight)}
    >
      <div className="flex items-start gap-2">
        <Mark lead={lead} said={said} mark={mark} />
        <div className="min-w-0 flex-1">
          <NameLink lead={lead} said={said} orgId={orgId} />
          <p className="text-sm text-muted-foreground">
            <AskedAbout lead={lead} said={said} />
          </p>
          <p className={cn("mt-1 text-[0.9375rem] font-bold", TEXTS[place])}>{nowText(said, lead, waits)}</p>
          <p className="text-sm">
            <Seller lead={lead} said={said} />
          </p>
        </div>
      </div>
      {onMove && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label={interpolate(t("ProspectMoveWho"), { name: isolated(lead.name || t("UnknownCustomer")) })}
          onClick={onMove}
          className={cn(outlineButton, "relative z-10 mt-2.5 w-full px-3")}
        >
          {t("ProspectMove")}
        </button>
      )}
    </li>
  );
}

/** A lead that is over: when, how, and perhaps a way back. */
export function ClosedLeadRow({ lead, said, orgId, detail, children }: RowProps & Readonly<{ detail: ReactNode; children?: ReactNode }>) {
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t py-3 first:border-t-0">
      <div className="relative min-w-0 flex-[1_1_200px]">
        <NameLink lead={lead} said={said} orgId={orgId} />
        <p className="text-sm text-muted-foreground">
          <AskedAbout lead={lead} said={said} />
        </p>
        <p className="text-sm">{detail}</p>
      </div>
      {children}
    </li>
  );
}
