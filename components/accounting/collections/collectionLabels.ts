/** Badge colours and translated labels for Collections statuses, methods and request types. */

export function statusBadgeClass(status: string) {
  if (["PAID", "CLEARED", "APPROVED", "SENT"].includes(status)) return "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-950/50";
  if (["OVERDUE", "RETURNED", "REJECTED", "FAILED"].includes(status)) return "bg-rose-100 text-rose-800 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-200 dark:hover:bg-rose-950/50";
  if (["PARTIALLY_PAID", "DEPOSITED", "RESCHEDULED", "SUBMITTED"].includes(status)) return "bg-amber-100 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-200 dark:hover:bg-amber-950/50";
  return "bg-muted text-foreground hover:bg-muted";
}

function sourceLabel(value: string) {
  return value.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

export function collectionLabel(t: (key: string) => string, value: string) {
  const key = `CollectionLabel_${value}`;
  const translated = t(key);
  return translated === key ? sourceLabel(value) : translated;
}
