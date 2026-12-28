"use client";
import type { ReactNode } from "react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/** The account has a line of its own on a phone, with its two sides under it. */
const columns = "grid grid-cols-2 gap-x-5 @min-[560px]:grid-cols-[minmax(0,1fr)_minmax(8rem,auto)_minmax(8rem,auto)]";

/** The accounts an entry touches, with what is debited and credited to each. */
export function LinesTable({ children }: Readonly<{ children: ReactNode }>) {
  const { t } = useLanguage();
  return (
    <div role="table" aria-label={t("JourLines")} className="@container max-w-3xl [overflow-wrap:anywhere]">
      <div role="row" className={cn(columns, "border-b pb-1.5 text-[0.9375rem] text-muted-foreground")}>
        <span role="columnheader" className="col-span-2 @min-[560px]:col-span-1">{t("Account")}</span>
        <span role="columnheader" className="@min-[560px]:text-end">{t("Debit")}</span>
        <span role="columnheader" className="text-end">{t("Credit")}</span>
      </div>
      {children}
    </div>
  );
}

export function LineOfTable({ account, debit, credit, testIds }: Readonly<{
  account: ReactNode;
  debit: ReactNode;
  credit: ReactNode;
  testIds?: Readonly<{ row: string; debit: string; credit: string }>;
}>) {
  return (
    <div role="row" data-testid={testIds?.row} className={cn(columns, "border-b py-2.5")}>
      <div role="cell" className="col-span-2 min-w-0 @min-[560px]:col-span-1">{account}</div>
      <span role="cell" data-testid={testIds?.debit} className="font-bold @min-[560px]:text-end">{debit}</span>
      <span role="cell" data-testid={testIds?.credit} className="text-end font-bold">{credit}</span>
    </div>
  );
}

/** The side of a line that has no amount. */
export const NoAmount = () => <span className="font-medium text-muted-foreground">-</span>;
