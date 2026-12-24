"use client";
import { useEffect, useState } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatMessageStampParts, formatMessageStampTitle } from "@/lib/messageStamp";

const MINUTE_MS = 60_000;
/** Latin digits and a 24-hour clock in both languages. */
const LOCALES = { ar: "ar-u-hc-h23-nu-latn", en: "en-GB" } as const;

/**
 * The present, moving on by itself, so that "today" turns into "yesterday" on an open page. It moves as
 * each minute of the clock starts, so a new day is not noticed up to a minute late.
 */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const waitForTheMinute = () => {
      timer = setTimeout(() => {
        setNow(Date.now());
        waitForTheMinute();
      }, MINUTE_MS - (Date.now() % MINUTE_MS));
    };
    waitForTheMinute();
    return () => clearTimeout(timer);
  }, []);
  return now;
}

/** When something happened, on the reader's own clock: "16:05", "Yesterday 16:05", "19 Dec 16:05". */
export function When({ at, now, short }: Readonly<{
  at: number;
  now: number;
  /** For a narrow column: the time only for today, the day only before that. */
  short?: boolean;
}>) {
  const { t, locale } = useLanguage();
  const latin = LOCALES[locale === "ar" ? "ar" : "en"];
  const { prefix, body } = formatMessageStampParts(at, { locale: latin, now, yesterdayLabel: t("TalkYesterday") });
  const today = new Date(at).toDateString() === new Date(now).toDateString();
  const day = new Intl.DateTimeFormat(latin, { day: "numeric", month: "short" }).format(at);
  return (
    <time dateTime={new Date(at).toISOString()} title={formatMessageStampTitle(at, { locale: latin })} className="whitespace-nowrap">
      {short && !today ? (
        (prefix ?? day)
      ) : (
        <>
          {/* Apart from each other, so that the word's direction does not turn the time around. */}
          {prefix && <bdi>{prefix} </bdi>}
          <bdi>{body}</bdi>
        </>
      )}
    </time>
  );
}
