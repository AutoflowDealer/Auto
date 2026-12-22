import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";
import { CarShape, carShapeFor, type CarTone } from "./CarShape";
import type { Delivery, Payout } from "./types";
import { carName, counted, type Wording } from "./wording";

/** Cars drawn in one row; the rest become a number. */
const DRAWN_DEALS = 6;

const rowGrid =
  "grid grid-cols-[minmax(0,1fr)_8rem] items-center gap-3 border-t py-3.5 @min-[640px]:grid-cols-[minmax(0,1fr)_178px_128px] @min-[640px]:gap-4 @min-[1080px]:grid-cols-[minmax(0,1fr)_190px_128px] @min-[1080px]:gap-[22px]";

/** One thing to do: what it is, a picture of how much, and where to do it. */
export function Row({ title, detail, partial, picture, action }: {
  title: ReactNode;
  detail?: ReactNode;
  /** The read stopped at its cap, so the row says there may be more. */
  partial?: boolean;
  picture?: ReactNode;
  action: { href: string; label: string };
}) {
  const { t } = useLanguage();
  return (
    <li className={cn("group/row", rowGrid)}>
      <div className="col-span-full min-w-0 @min-[640px]:col-span-1">
        <p className="text-base font-semibold rtl:font-bold">{title}</p>
        {detail && <p className="text-sm text-muted-foreground">{detail}</p>}
        {partial && <p className="text-sm text-(--show-amber-text)">{t("ShowPartial")}</p>}
      </div>
      <div className="min-w-0">{picture}</div>
      <Link
        prefetch={false}
        href={action.href}
        className="flex min-h-11 items-center justify-center rounded-full border border-(--show-pill) px-2 text-center text-sm font-medium transition-colors hover:border-(--show-pill-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--show-accent-text) group-first/row:border-(--show-ink) group-first/row:bg-(--show-ink) group-first/row:text-(--show-ink-text) group-first/row:hover:bg-(--show-ink-hover)"
      >
        {action.label}
      </Link>
    </li>
  );
}

/** Nothing found, but the read stopped at its cap: not the same as nothing to do. */
export function PartialRow({ kind, href }: { kind: string; href: string }) {
  const { t } = useLanguage();
  return <Row title={kind} partial action={{ href, label: t("ShowOpenList") }} />;
}

export function RowSkeleton() {
  return (
    <li aria-hidden className={rowGrid}>
      <div className="col-span-full space-y-2 @min-[640px]:col-span-1">
        <div className="h-5 w-3/5 animate-pulse rounded-full bg-(--show-idle)/70 motion-reduce:animate-none" />
        <div className="h-4 w-4/5 animate-pulse rounded-full bg-(--show-idle)/50 motion-reduce:animate-none" />
      </div>
      <div />
      <div className="h-11 animate-pulse rounded-full bg-(--show-idle)/50 motion-reduce:animate-none" />
    </li>
  );
}

/**
 * A name as someone typed it, in whichever language: isolated so that it cannot
 * reorder the words and amounts around it. A space at its end would be lost with
 * it, so it goes (https://www.w3.org/International/articles/inline-bidi-markup/).
 */
export function StoredName({ children }: { children: string }) {
  return <bdi>{children.trim()}</bdi>;
}

/** Stands for the name while the sentence around it is put together. */
const NAME_SLOT = "\uFFFC";

/** A sentence with a stored name inside it. */
export function sentenceWithName(name: string, sentence: (slot: string) => string): ReactNode {
  const [before, after] = sentence(NAME_SLOT).split(NAME_SLOT);
  return (
    <>
      {before}
      <StoredName>{name}</StoredName>
      {after}
    </>
  );
}

export const comma = ({ locale }: Wording) => (locale === "ar" ? "، " : ", ");

/** Facts beside each other, whichever of them are known. */
export function Facts({ facts, wording }: { facts: ReactNode[]; wording: Wording }) {
  return facts.filter(Boolean).map((fact, index) => (
    <Fragment key={index}>
      {index > 0 && comma(wording)}
      {fact}
    </Fragment>
  ));
}

/** Longer facts that each stay in one piece: a line of their own on a phone, side by side where there is room. */
export function FactLines({ facts, wording }: { facts: ReactNode[]; wording: Wording }) {
  const known = facts.filter(Boolean);
  return known.map((fact, index) => (
    <Fragment key={index}>
      {index > 0 && " "}
      <span className="block @min-[640px]:inline-block">
        {fact}
        {index < known.length - 1 && <span className="hidden @min-[640px]:inline">{comma(wording).trim()}</span>}
      </span>
    </Fragment>
  ));
}

/** The row's cars, each opening its own deal. */
export function DealCars<T extends Payout | Delivery>({ deals, tone, href, caption, wording, moreHref }: {
  deals: T[];
  tone: CarTone;
  href: (deal: T) => string;
  caption?: (deal: T) => string | null;
  wording: Wording;
  moreHref: string;
}) {
  const hidden = deals.length - DRAWN_DEALS;
  return (
    <ul className="flex flex-wrap items-start gap-x-3 gap-y-1">
      {deals.slice(0, DRAWN_DEALS).map((deal) => {
        const words = caption?.(deal);
        const name = carName(deal.vehicle, wording.t, "full");
        return (
          <li key={deal.applicationId} className={deals.length > 2 ? "w-[50px] @min-[1080px]:w-[54px]" : "w-16"}>
            <Link
              prefetch={false}
              href={href(deal)}
              title={name}
              className="flex min-h-11 flex-col justify-center rounded-lg text-center text-sm font-medium leading-snug text-(--show-amber-text) outline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
            >
              <CarShape shape={carShapeFor(deal.vehicle)} tone={tone} />
              <span className="sr-only">
                <StoredName>{name}</StoredName>{" "}
              </span>
              {words && <span className="whitespace-nowrap">{words}</span>}
            </Link>
          </li>
        );
      })}
      {hidden > 0 && (
        <li>
          <Link
            prefetch={false}
            href={moreHref}
            className="flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
          >
            {counted(wording, "ShowOthers", hidden)}
          </Link>
        </li>
      )}
    </ul>
  );
}

/** The part of a whole, for counts too large to draw one by one. The row's title says the numbers. */
export function ShareBar({ part, total }: { part: number; total: number }) {
  return (
    <div aria-hidden data-share-bar className="flex h-2.5 max-w-[190px] gap-1">
      <span className="rounded-full bg-(--show-accent)" style={{ flex: part }} />
      {total > part && <span className="rounded-full bg-(--show-idle)" style={{ flex: total - part }} />}
    </div>
  );
}
