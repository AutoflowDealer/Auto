"use client";
import type { MouseEvent, ReactNode } from "react";
import Link from "next/link";
import { BillShape, CarShape, PersonShape, carShapeFor, type CarTone } from "@/components/page-kit/CarShape";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { cn } from "@/lib/utils";
import { useKeyHint } from "./searchKeys";
import { isolated, lookedThrough, whereWeLooked, type FoundCar, type Group, type GroupKind, type SearchAccess } from "./searchView";

/** What the search window shows under its box. */

const focusRing = "focus-visible:outline-2 focus-visible:outline-(--show-accent-text)";
const textLink = cn(
  "inline-flex min-h-11 items-center rounded-lg font-bold text-(--show-accent-text) underline-offset-4 hover:underline",
  focusRing,
);

const CAR_TONES: Partial<Record<FoundCar["status"], CarTone>> = {
  SOLD: "idle",
  ARCHIVED: "idle",
  SOURCING: "outline",
  RESERVED: "waiting",
};

function Picture({ kind, car }: Readonly<{ kind: GroupKind; car?: FoundCar }>) {
  return (
    <span className="grid w-14 shrink-0 place-items-center sm:w-16 [&_[data-bill]]:w-5 [&_[data-person]]:w-5">
      {kind === "cars" && <CarShape shape={carShapeFor(car)} tone={(car && CAR_TONES[car.status]) ?? "sold"} />}
      {kind === "deals" && <BillShape tone="accent" />}
      {kind === "customers" && <PersonShape tone="idle" />}
      {kind === "leads" && <PersonShape tone="accent" />}
    </span>
  );
}

/** Before anything is typed: what this person can find, and by what. */
export function WhatCanBeFound({ t, access }: Readonly<{ t: Wording["t"]; access: SearchAccess }>) {
  const keys = useKeyHint();
  const kinds: { kind: GroupKind; name: string; by: string }[] = [
    ...(access.cars ? [{ kind: "cars", name: t("FindCar"), by: t("FindCarBy") } as const] : []),
    ...(access.customers
      ? [{ kind: "customers", name: t(access.leads ? "FindCustomerAndLeads" : "FindCustomer"), by: t("FindCustomerBy") } as const]
      : []),
    ...(access.deals ? [{ kind: "deals", name: t("FindDeal"), by: t("FindDealBy") } as const] : []),
  ];
  return (
    <>
      <ul className="mt-5 grid gap-4">
        {kinds.map(({ kind, name, by }) => (
          <li key={kind} className="flex items-center gap-3">
            <Picture kind={kind} />
            <span className="min-w-0">
              <span className="block font-bold">{name}</span>
              <span className="block text-muted-foreground">{by}</span>
            </span>
          </li>
        ))}
      </ul>
      {keys && (
        <p className="mt-6 hidden border-t pt-4 text-sm text-muted-foreground sm:block">
          {interpolate(t("FindKeys"), { keys: isolated(keys) })}
        </p>
      )}
    </>
  );
}

export function Results({ t, groups, onOpen }: Readonly<{
  t: Wording["t"];
  groups: readonly Group[];
  onOpen: (event: MouseEvent) => void;
}>) {
  return groups.map(({ kind, title, rows, all }) => (
    <section key={kind} className="mt-5">
      <h3 id={`found-${kind}`} className="text-sm font-bold text-muted-foreground">{title}</h3>
      <ul aria-labelledby={`found-${kind}`} className="mt-1 divide-y">
        {rows.map(({ id, href, name, facts, car }) => (
          <li key={id}>
            <Link
              href={href}
              prefetch={false}
              onClick={onOpen}
              className={cn("-mx-2 flex min-h-15 items-center gap-3 rounded-[14px] px-2 py-2 transition-colors hover:bg-(--show-panel)", focusRing)}
            >
              <Picture kind={kind} car={car} />
              <span className="min-w-0">
                <span className="block font-bold"><bdi>{name}</bdi></span>
                {facts && <span className="block text-[0.9375rem] text-muted-foreground">{facts}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
      {all && (
        <p className="flex flex-wrap items-center gap-x-2 border-t">
          <span className="text-muted-foreground">{t("FindFirstFive")}</span>
          <Link href={all.href} prefetch={false} onClick={onOpen} className={textLink}>{all.label}</Link>
        </p>
      )}
    </section>
  ));
}

/** Where the search looked, what it could not look at, and the pages that can. */
export function NothingFound({ wording, orgId, words, access, onOpen }: Readonly<{
  wording: Wording;
  orgId: string;
  words: string;
  access: SearchAccess;
  onOpen: (event: MouseEvent) => void;
}>) {
  const { t } = wording;
  const looked = lookedThrough(words, access);
  const byName = looked.cars || looked.customers;
  return (
    <div className="mt-2 grid gap-2">
      <p>{whereWeLooked(wording, looked)}</p>
      {byName && <p>{t("FindSpelling")}</p>}
      {!byName && (access.cars || access.customers) && <p>{t("FindRestShort")}</p>}
      {byName && (
        <div className="mt-1 grid justify-items-start">
          {looked.cars && (
            <Link href={`/${orgId}/vehicles`} prefetch={false} onClick={onOpen} className={textLink}>{t("FindModelElsewhere")}</Link>
          )}
          {looked.customers && (
            <Link href={`/${orgId}/customers`} prefetch={false} onClick={onOpen} className={textLink}>{t("FindPhoneElsewhere")}</Link>
          )}
        </div>
      )}
    </div>
  );
}

export function CouldNotSearch({ t, onRetry }: Readonly<{ t: Wording["t"]; onRetry: () => void }>) {
  return (
    <>
      <p className="mt-2">{t("FindFailedNote")}</p>
      <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-4")}>{t("WorkRetry")}</button>
    </>
  );
}

/** Rows on their way. The words beside it say what is happening. */
export function RowsLoading(): ReactNode {
  return (
    <div aria-hidden className="mt-5 grid gap-5">
      {["w-2/5", "w-3/5", "w-1/2"].map((width) => (
        <div key={width} className="flex items-center gap-3">
          <span className={cn(skeletonBar, "h-6 w-14 shrink-0 sm:w-16")} />
          <span className="grid flex-1 gap-2">
            <span className={cn(skeletonBar, "h-4", width)} />
            <span className={cn(skeletonBar, "h-3 w-1/3")} />
          </span>
        </div>
      ))}
    </div>
  );
}
