function formatters(locale: string) {
  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    year: "numeric",
    numberingSystem: "latn",
  };
  return {
    date: new Intl.DateTimeFormat(locale, options),
    time: new Intl.DateTimeFormat(locale, {
      ...options,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }),
  };
}
const english = formatters("en-GB");
// The month names of the tasks and the dashboard: two names for one month on a page read as two dates.
const arabic = formatters("ar");
export function leadDate(
  ts: number | null | undefined,
  locale: string,
  time = false,
) {
  if (ts == null || !Number.isFinite(ts)) return "—";
  return (locale === "ar" ? arabic : english)[time ? "time" : "date"].format(
    ts,
  );
}
