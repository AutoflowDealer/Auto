"use client";

/** The small display pieces of the Collections screen. */

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useCurrencyFormatter } from "@/hooks/useCurrencyFormatter";
import { Badge } from "@/components/ui/badge";
import { TableCell, TableRow } from "@/components/ui/table";
import { collectionLabel, statusBadgeClass } from "./collectionLabels";

/**
 * "Drawer: {name}" with the drawer name isolated. A finance company's name is
 * free text (Latin in an Arabic screen, "Co." or "(Jordan)" endings): unisolated,
 * its trailing punctuation reorders against the surrounding direction.
 */
export function DrawerLine({ template, name }: { template: string; name: string }) {
  const [before, after = ""] = template.split("{name}");
  return (
    <>
      {before}
      <bdi>{name}</bdi>
      {after}
    </>
  );
}

export function Metric({ icon: Icon, label, value, tone, incomplete, net, uncertain }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; tone?: "success" | "danger"; incomplete?: boolean; net?: boolean; uncertain?: boolean }) {
  const { t } = useLanguage();
  const color = tone === "success" ? "text-emerald-600 dark:text-emerald-400" : tone === "danger" ? "text-rose-600 dark:text-rose-400" : "text-foreground";
  return (
    <div className="rounded-md border border-border bg-card p-3">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Icon className="h-4 w-4" />
        {label}
      </div>
      <p className={`mt-2 text-lg font-semibold ${color}`}>{value}</p>
      {/* SCRUM-265: a figure built from a capped read is never shown as exact. A figure that nets refunds
          (`net`) can be hidden-refund overstated, so it is "partial", never "at least". */}
      {/* SCRUM-264: a payment whose day the stored facts cannot name is left out, so the figure is partial in a way that is neither "at least" nor "at most". */}
      {incomplete && <p role="status" className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">{t((uncertain ? "CollectionMetricDateUncertain" : net ? "CollectionMetricIncompleteNet" : "CollectionMetricIncomplete") as any)}</p>}
    </div>
  );
}

/**
 * SCRUM-265: shown under a report whose backend read stopped at its row cap. `net` is for a report
 * whose total subtracts refunds: the earliest rows were read, so a hidden refund makes the shown total
 * too high as easily as a hidden receipt makes it too low.
 */
export function IncompleteReportNotice({ incomplete, net, uncertain }: { incomplete?: boolean; net?: boolean; uncertain?: boolean }) {
  const { t } = useLanguage();
  if (!incomplete) return null;
  return <p role="alert" className="text-xs font-medium text-amber-700 dark:text-amber-300">{t((uncertain ? "CollectionReportDateUncertain" : net ? "CollectionReportIncompleteNet" : "CollectionReportIncomplete") as any)}</p>;
}

export function StatusBadge({ status }: { status: string }) {
  const { t } = useLanguage();
  return <Badge variant="outline" className={statusBadgeClass(status)}>{collectionLabel(t, status)}</Badge>;
}

export function EmptyRow({ colSpan, label }: { colSpan: number; label: string }) {
  return (
    <TableRow>
      <TableCell colSpan={colSpan} className="py-8 text-center text-muted-foreground">{label}</TableCell>
    </TableRow>
  );
}

export function ReportPanel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-card p-4 space-y-3">
      <h3 className="font-semibold text-foreground">{title}</h3>
      {children}
    </div>
  );
}

export function MethodTotals({ totals }: { totals: Record<string, number> }) {
  const formatCurrency = useCurrencyFormatter();
  const { t } = useLanguage();
  const entries = Object.entries(totals);
  if (entries.length === 0) return <p className="text-sm text-muted-foreground">{t("NoCollectionsForDate" as any)}</p>;
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {entries.map(([method, amount]) => (
        <div key={method} className="flex justify-between rounded-md bg-muted/50 px-3 py-2 text-sm">
          <span>{collectionLabel(t, method)}</span>
          <span className="font-medium">{formatCurrency(amount)}</span>
        </div>
      ))}
    </div>
  );
}
