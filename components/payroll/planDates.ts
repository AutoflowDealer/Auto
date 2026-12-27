export function dayText(time: number) {
  const day = new Date(time);
  return Number.isFinite(day.getTime()) ? day.toISOString().slice(0, 10) : "";
}
export function dayLabel(time: number, locale: string) {
  return dayText(time)
    ? new Intl.DateTimeFormat(locale === "ar" ? "ar-JO" : "en-GB", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(time)
    : "—";
}
export const todayText = () => dayText(Date.now());

export function repaymentTime(value: string, issued: number) {
  return value === dayText(issued) ? issued : Date.parse(value);
}

// Preview only. Every resulting day and amount is submitted for server validation.
export function repeatDates(start: string, count: number): string[] {
  if (
    !start ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 120 ||
    dayText(Date.parse(start)) !== start
  )
    return [];
  const anchor = new Date(start);
  return Array.from({ length: count }, (_, offset) => {
    const year = anchor.getUTCFullYear();
    const month = anchor.getUTCMonth() + offset;
    const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    return dayText(Date.UTC(year, month, Math.min(anchor.getUTCDate(), last)));
  });
}
