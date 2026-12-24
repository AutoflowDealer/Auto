"use client";

import type { UsePaginatedQueryReturnType } from "convex/react";
import type { api } from "@/convex/_generated/api";
import { formatCollectionPaymentDate } from "@/lib/collectionDateFormat";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useCurrencyFormatter } from "@/hooks/useCurrencyFormatter";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { collectionLabel } from "./collectionLabels";
import { EmptyRow, StatusBadge } from "./collectionParts";

type PaymentsPage = UsePaginatedQueryReturnType<typeof api.collections.listPayments>;

export function PaymentsTable({ payments, paymentLoadStatus, loadMorePayments }: {
  payments: PaymentsPage["results"];
  paymentLoadStatus: PaymentsPage["status"];
  loadMorePayments: PaymentsPage["loadMore"];
}) {
  const { t, locale } = useLanguage();
  const formatCurrency = useCurrencyFormatter();

  return (
    <>
          <div className="rounded-md border border-border overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>{t("Date" as any)}</TableHead>
                  <TableHead>{t("Customer" as any)}</TableHead>
                  <TableHead>{t("Method" as any)}</TableHead>
                  <TableHead>{t("Status" as any)}</TableHead>
                  <TableHead>{t("Reference" as any)}</TableHead>
                  <TableHead className="text-right">{t("Amount" as any)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {!payments ? (
                  <EmptyRow colSpan={6} label={t("LoadingPayments" as any)} />
                ) : payments.length === 0 ? (
                  <EmptyRow colSpan={6} label={t("NoPaymentsRecorded" as any)} />
                ) : (
                  payments.map((payment) => (
                    <TableRow key={payment._id}>
                      <TableCell className="font-medium">{formatCollectionPaymentDate(payment, locale)}</TableCell>
                      <TableCell>
                        <div className="font-medium">{payment.customerName}</div>
                        <div className="text-xs text-muted-foreground">{payment.receivableTitle || payment.vehicleLabel || "-"}</div>
                      </TableCell>
                      <TableCell>{collectionLabel(t, payment.method)}</TableCell>
                      <TableCell><StatusBadge status={payment.status} /></TableCell>
                      <TableCell className="text-muted-foreground">{payment.reference || "-"}</TableCell>
                      <TableCell className={`text-right font-semibold ${payment.direction === "IN" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                        {payment.direction === "IN" ? "+" : "-"}{formatCurrency(payment.amount)}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          {paymentLoadStatus === "CanLoadMore" && <Button variant="outline" onClick={() => loadMorePayments(75)}>{t("LoadMore" as any)}</Button>}
    </>
  );
}
