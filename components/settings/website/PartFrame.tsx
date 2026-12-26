"use client";
import { useId, useState, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ClashNotices } from "@/components/settings/EditParts";
import { SaveBar } from "@/components/settings/SaveBar";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { PART_KEY, PARTS, type Part } from "./siteFacts";
import type { SiteEdits } from "./useSite";

const QUESTION = {
  address: "SiteAskAddress", show: "SiteAskShow", look: "SiteAskLook", requests: "SiteAskRequests", publish: "SiteAskPublish",
} as const satisfies Record<Part, string>;

/** One of the five parts: its question, where it stands among the five, and the way on. */
export function PartFrame({ site, part, note, onGo, last, children }: Readonly<{
  site: SiteEdits;
  part: Part;
  /** When a change made here is seen, or works. */
  note: string;
  /** To another part, or to the overview (null). */
  onGo: (part: Part | null) => void;
  /** The main button of the last part. */
  last?: ReactNode;
  children: ReactNode;
}>) {
  const { t } = useLanguage();
  const [refused, setRefused] = useState<string | null>(null);
  const at = PARTS.indexOf(part);

  async function goOn() {
    setRefused(null);
    try {
      if (site.dirty && !(await site.save())) return;
      onGo(PARTS[at + 1] ?? null);
    } catch (error) {
      setRefused(site.why(error));
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => onGo(null)}
        className="-mb-2 flex min-h-11 items-center gap-1 rounded-lg font-bold text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
      >
        <ChevronRight aria-hidden className="size-4 ltr:rotate-180" />
        {t("SiteAllParts")}
      </button>
      <PageHead title={t(QUESTION[part])} />
      <Steps at={at} onGo={onGo} />
      <ClashNotices clashes={site.clashes} />
      <div className="space-y-6">{children}</div>
      <SaveBar note={note} refused={refused}>
        {at > 0 && (
          <button type="button" onClick={() => onGo(PARTS[at - 1])} className={outlineButton}>
            {t("SiteBack")}
          </button>
        )}
        {last ?? (
          <button
            type="button"
            aria-disabled={site.saving}
            onClick={goOn}
            className={cn(mainButton, "aria-disabled:opacity-70")}
          >
            {t(site.saving ? "WorkSaving" : site.dirty ? "SiteSaveContinue" : "SiteContinue")}
          </button>
        )}
      </SaveBar>
    </>
  );
}

/** The five parts in their order. Any of them can be opened at any time. */
function Steps({ at, onGo }: Readonly<{ at: number; onGo: (part: Part) => void }>) {
  const { t } = useLanguage();
  return (
    <nav aria-label={t("SiteParts")}>
      <p className="mb-1 font-bold @min-[560px]:hidden">
        {interpolate(t("SitePartOf"), { n: at + 1, part: t(PART_KEY[PARTS[at]]) })}
      </p>
      <ol className="grid grid-cols-5 gap-1.5">
        {PARTS.map((part, index) => (
          <li key={part} className="min-w-0">
            <button
              type="button"
              onClick={() => onGo(part)}
              aria-current={index === at ? "step" : undefined}
              className="flex min-h-11 w-full flex-col justify-center gap-1.5 rounded-lg text-start text-[0.9375rem] focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
            >
              <span
                aria-hidden
                className={cn(
                  "h-2 w-full rounded",
                  index < at && "bg-foreground",
                  index === at && "bg-(--show-accent)",
                  index > at && "bg-(--show-idle)",
                )}
              />
              <span className={cn("sr-only @min-[560px]:not-sr-only", index === at ? "font-extrabold" : "text-muted-foreground")}>
                {t(PART_KEY[part])}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/** A small title over a group of fields or switches. */
export function PartGroup({ title, note, children }: Readonly<{ title: string; note?: ReactNode; children: ReactNode }>) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="border-b pb-2 text-[1.0625rem] font-extrabold">
        {title}
      </h2>
      {note && <div className="space-y-1 pt-3 text-[0.9375rem] text-muted-foreground">{note}</div>}
      {children}
    </section>
  );
}
