import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { OrgBranding } from "./DocumentLetterhead";

/**
 * The parts every printed paper is made of (SCRUM-1207). They are printed by the browser and also
 * drawn into a PDF by html2canvas 1.4.1, which reads neither oklch colours nor letter-spaced
 * Arabic: so colours are plain hex here, and no text is spaced out. A paper is always light, and
 * says nothing by colour alone, because many printers have no colour.
 *
 * `data-paper-keep` marks what a page may not cut in two (lib/paperPages.ts for the PDF); the
 * `break-inside-avoid` beside it says the same to the browser's own printing.
 */

/** A4 at 96 dots an inch, for papers that are drawn into a PDF and never seen on the screen. */
export const FILE_PAPER = "hidden w-[210mm] min-h-[297mm] px-12 py-11";

export function PaperSheet({ id, rtl, className, children }: Readonly<{
  id: string;
  rtl: boolean;
  className?: string;
  children: ReactNode;
}>) {
  return (
    <div
      id={id}
      dir={rtl ? "rtl" : "ltr"}
      className={cn(
        "@container box-border bg-white text-start font-cairo text-[15px] font-medium leading-[1.6] text-[#1c1917] tabular-nums scheme-light [overflow-wrap:anywhere]",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A figure, a phone or a chassis number: read left to right in both languages. */
export function Ltr({ children }: Readonly<{ children: ReactNode }>) {
  return <bdi dir="ltr">{children}</bdi>;
}

/** Whose paper it is on one side, and what it is on the other. */
export function PaperHead({ branding, title, facts }: Readonly<{
  branding?: OrgBranding;
  title: string;
  facts: readonly (readonly [label: string, value: ReactNode])[];
}>) {
  const legal = branding?.legalName?.trim();
  const trade = branding?.name?.trim();
  const name = legal || trade;
  return (
    <header
      data-paper-keep
      className="mb-5 flex break-inside-avoid flex-wrap items-start justify-between gap-x-8 gap-y-3 border-b-[3px] pb-4"
      style={{ borderBottomColor: branding?.primaryColor || "#1c1917" }}
    >
      <div className="flex min-w-0 flex-[1_1_280px] flex-wrap items-center gap-x-4 gap-y-2">
        {branding?.logoUrl && <img src={branding.logoUrl} alt="" className="h-14 max-w-[130px] shrink-0 object-contain" />}
        <div className="min-w-0 flex-[1_1_180px]">
          {name && <p className="text-[19px] font-bold leading-[1.4]"><bdi>{name}</bdi></p>}
          {trade && trade !== name && <p className="text-[13px] text-[#57534e]"><bdi>{trade}</bdi></p>}
          {branding?.address && <p className="text-[13px] text-[#57534e]"><bdi>{branding.address}</bdi></p>}
          {branding?.phone && <p className="text-[13px] text-[#57534e]"><Ltr>{branding.phone}</Ltr></p>}
        </div>
      </div>
      <div className="min-w-0">
        <h2 className="text-[23px] font-extrabold leading-[1.35]">{title}</h2>
        {facts.map(([label, value]) => (
          <p key={label} className="text-[13px] text-[#57534e]">{label}: <span className="font-semibold text-[#1c1917]">{value}</span></p>
        ))}
      </div>
    </header>
  );
}

export function PaperHeading({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <h3 data-paper-keep="next" className="mb-1 mt-5 break-after-avoid text-[16px] font-extrabold">{children}</h3>
  );
}

export type Pair = readonly [label: string, value: ReactNode];

/** What was recorded, name beside value. What was never recorded is a dash. */
export function PaperPairs({ pairs }: Readonly<{ pairs: readonly Pair[] }>) {
  return (
    <dl>
      {pairs.map(([label, value]) => (
        <div
          key={label}
          data-paper-keep
          className="flex break-inside-avoid justify-between gap-x-5 border-b border-[#d6d3d1] py-[5px] @max-[420px]:flex-wrap"
        >
          <dt className="shrink-0 text-[#57534e]">{label}</dt>
          <dd className="ms-auto min-w-0 text-end font-semibold">{value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Two groups side by side on paper, one under the other on a phone. */
export function PaperHalves({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="grid items-start gap-x-8 @min-[600px]:grid-cols-2 print:grid-cols-2">{children}</div>;
}

/** The one amount a paper is about, over what follows it. */
export function PaperTotal({ label, children }: Readonly<{ label: string; children: ReactNode }>) {
  return (
    <div
      data-paper-keep
      className="mt-6 flex break-inside-avoid items-baseline justify-between gap-6 border-y-2 border-[#1c1917] bg-[#f7f5f3] px-3 py-2.5 font-extrabold"
    >
      <p>{label}</p>
      <p className="text-[21px]">{children}</p>
    </div>
  );
}

/** Room to sign by hand. The places to sign are never parted from each other. */
export function PaperSigns({ places }: Readonly<{ places: readonly { key: string; label: ReactNode }[] }>) {
  return (
    <div data-paper-keep className="mt-6 grid break-inside-avoid grid-cols-2 gap-8 pt-14">
      {places.map(({ key, label }) => (
        <p key={key} className="border-t border-[#1c1917] pt-2 text-[14px] font-semibold only:col-start-2">{label}</p>
      ))}
    </div>
  );
}

/** A stored text with one {place} in it, filled with a name that keeps its own direction. */
export function PaperFilled({ text, place, children }: Readonly<{ text: string; place: string; children: ReactNode }>) {
  const [before, after = ""] = text.split(`{${place}}`);
  return <>{before}<bdi>{children}</bdi>{after}</>;
}
