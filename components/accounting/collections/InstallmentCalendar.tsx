"use client";

import { useMemo, useState } from "react";
import { useQuery } from "convex/react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { api } from "@/convex/_generated/api";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { buttonVariants } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { formatCollectionDate } from "@/lib/collectionDateFormat";
import { dateFnsLocale } from "@/lib/dateLocale";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./collectionParts";

function dayKey(value: number): string {
  return format(new Date(value), "yyyy-MM-dd");
}

/** `money`: an amount in words, as the page around it says its amounts. */
export function InstallmentCalendar({ money }: Readonly<{ money: (amount: number) => string }>) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const [month, setMonth] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState<Date | undefined>(new Date());

  const rangeStart = useMemo(() => startOfMonth(month).getTime(), [month]);
  const rangeEnd = useMemo(() => endOfMonth(month).getTime(), [month]);

  const receivables = useQuery(
    api.collections.listReceivablesDueBetween,
    activeOrgId ? { orgId: activeOrgId, startDate: rangeStart, endDate: rangeEnd } : "skip"
  );

  const byDay = useMemo(() => {
    const map = new Map<string, NonNullable<typeof receivables>>();
    for (const row of receivables ?? []) {
      const key = dayKey(row.dueDate);
      const existing = map.get(key) ?? [];
      existing.push(row);
      map.set(key, existing);
    }
    return map;
  }, [receivables]);

  const daysWithReceivables = useMemo(
    () => [...byDay.keys()].map((key) => new Date(`${key}T00:00:00`)),
    [byDay]
  );
  const today = new Date();
  const overdueDays = useMemo(
    () => daysWithReceivables.filter((d) => d < new Date(today.getFullYear(), today.getMonth(), today.getDate())),
    [daysWithReceivables]
  );

  const selectedKey = selectedDay ? dayKey(selectedDay.getTime()) : undefined;
  const selectedRows = selectedKey ? byDay.get(selectedKey) ?? [] : [];

  if (!activeOrgId) return null;
  if (receivables === undefined) {
    return <p className="p-8 text-center text-muted-foreground">{t("Loading" as any)}</p>;
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[auto_1fr]">
      <div className="rounded-md border border-border bg-card">
        <Calendar
          mode="single"
          locale={dateFnsLocale(locale)}
          classNames={{
            caption: "relative flex min-h-11 items-center justify-center",
            nav_button: "inline-flex size-11 items-center justify-center rounded-full hover:bg-muted rtl:rotate-180",
            nav_button_previous: "absolute start-0",
            nav_button_next: "absolute end-0",
            // Wide enough for the Arabic names of the days, and seven still fit a 320 pixel phone.
            head_cell: "w-9 whitespace-nowrap text-xs font-normal text-muted-foreground",
            day: cn(buttonVariants({ variant: "ghost" }), "size-9 p-0 font-normal aria-selected:opacity-100"),
          }}
          month={month}
          onMonthChange={setMonth}
          selected={selectedDay}
          onSelect={setSelectedDay}
          modifiers={{ hasReceivables: daysWithReceivables, overdue: overdueDays }}
          modifiersClassNames={{
            // Not on the chosen day: its own colour must win, or its number cannot be read.
            hasReceivables: "font-semibold not-aria-selected:bg-amber-50 dark:not-aria-selected:bg-amber-950/40",
            overdue: "not-aria-selected:bg-rose-50 not-aria-selected:text-rose-700 dark:not-aria-selected:bg-rose-950/40 dark:not-aria-selected:text-rose-300",
          }}
        />
      </div>

      <div className="rounded-md border border-border bg-card p-4 space-y-3">
        <h3 className="font-semibold text-foreground">
          {selectedDay ? formatCollectionDate(selectedDay.getTime(), locale, "instant") : t("SelectADay" as any)}
        </h3>
        {selectedRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("NoInstallmentsDue" as any)}</p>
        ) : (
          <div className="space-y-2">
            {selectedRows.map((row) => (
              <div key={row._id} className="flex items-center justify-between rounded-md border border-border px-3 py-2 text-sm">
                <div>
                  <div className="font-medium">{row.customerName}</div>
                  <div className="text-xs text-muted-foreground">{row.vehicleLabel || row.title}</div>
                </div>
                <div className="text-end">
                  <div className="font-semibold">{money(row.outstandingAmount)}</div>
                  <div className="mt-1"><StatusBadge status={row.status} /></div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
