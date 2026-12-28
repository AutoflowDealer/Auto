"use client";

/** One supplier's page. What it shows is in `SupplierRecord`; this holds the way back and a read that failed. */
import Link from "next/link";
import { PageFrame } from "@/components/page-kit/PageFrame";
import type { Id } from "@/convex/_generated/dataModel";
import { SupplierRecord } from "./SupplierRecord";
import { loadErrorMessage, QueryErrorBoundary, useTranslate } from "./shared";

export { buildUpdate, formFromSupplier } from "./SupplierEditDialog";
export type { FullSupplier } from "./SupplierProfileSummary";

export function SupplierDetailScreen({ orgId, supplierId }: Readonly<{ orgId: Id<"organizations">; supplierId: Id<"suppliers"> }>) {
  const translate = useTranslate();
  return (
    <PageFrame className="max-w-[1040px]">
      <Link
        prefetch={false}
        href={`/${orgId}/suppliers`}
        className="mb-2 inline-flex min-h-11 items-center rounded-lg font-bold underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)"
      >
        {translate("SuppliersBack")}
      </Link>
      <QueryErrorBoundary
        key={`${orgId}:${supplierId}`}
        render={(error) => <p role="alert" className="py-8 font-bold">{loadErrorMessage(error, translate)}</p>}
      >
        <SupplierRecord orgId={orgId} supplierId={supplierId} />
      </QueryErrorBoundary>
    </PageFrame>
  );
}
