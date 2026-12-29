"use client";

import Link from "next/link";
import { usePaginatedQuery, type PaginationStatus } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { StatusBadge } from "@/components/vehicles/VehicleListStatusBadge";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { QueryErrorBoundary, useTranslate } from "./shared";

type Row = FunctionReturnType<typeof api.supplierRelationships.vehicles>["page"][number];
type PageView = { rows: Row[]; status: PaginationStatus; loadMore: (count: number) => void };
const PAGE_SIZE = 25;

function VehicleGroup({ title, rows, status, loadMore }: Readonly<PageView & { title: string }>) {
  const translate = useTranslate();
  const loading = status === "LoadingFirstPage";
  const incomplete = !loading && status !== "Exhausted";
  return (
    <section className="min-w-0 space-y-2" aria-label={title}>
      <h3 className="text-lg font-extrabold">{title}</h3>
      {loading && <output className="block text-muted-foreground">{translate("SuppliersRelationshipsLoading")}</output>}
      {!loading && rows.length === 0 && !incomplete && <p className="text-muted-foreground">{translate("SuppliersRelationshipsEmpty")}</p>}
      {!loading && (
        <ul>
          {rows.map((row) => (
            <li key={row.id} className="min-w-0 border-t py-2.5">
              {row.href
                ? <Link prefetch={false} href={row.href} className="inline-flex min-h-11 items-center break-words font-bold underline underline-offset-4"><bdi>{row.label}</bdi></Link>
                : <span className="break-words font-bold"><bdi>{row.label}</bdi></span>}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem] text-muted-foreground">
                <span>{translate(row.model === "SOURCED" ? "SuppliersRelationshipsSourced" : "SuppliersRelationshipsOwned")}</span>
                <StatusBadge status={row.status} t={translate} />
              </div>
            </li>
          ))}
        </ul>
      )}
      {incomplete && <output className="block text-(--show-amber-text)">{translate("SuppliersRelationshipsIncomplete")}</output>}
      {status === "CanLoadMore" && <button type="button" className={outlineButton} onClick={() => loadMore(PAGE_SIZE)}>{translate("SuppliersRelationshipsMore")}</button>}
      {status === "LoadingMore" && <output className="block text-muted-foreground">{translate("SuppliersRelationshipsLoading")}</output>}
    </section>
  );
}

export function SupplierRelationshipsView({ sourced, owned }: Readonly<{ sourced: PageView; owned: PageView }>) {
  const translate = useTranslate();
  const { dir } = useLanguage();
  return (
    <div dir={dir} className="min-w-0 space-y-5">
      <p className="text-muted-foreground">{translate("SuppliersRelationshipsScope")}</p>
      <div className="grid min-w-0 gap-x-8 gap-y-7 @min-[760px]:grid-cols-2">
        <VehicleGroup title={translate("SuppliersRelationshipsSourcedTitle")} {...sourced} />
        <VehicleGroup title={translate("SuppliersRelationshipsOwnedTitle")} {...owned} />
      </div>
    </div>
  );
}

function RelationshipsBody({ orgId, supplierId }: Readonly<{ orgId: Id<"organizations">; supplierId: Id<"suppliers"> }>) {
  const { isLoading, hasPermission } = usePermissions();
  const allowed = !isLoading && hasPermission("view:finance");
  const sourced = usePaginatedQuery(api.supplierRelationships.vehicles, allowed ? { orgId, supplierId, kind: "SOURCED" } : "skip", { initialNumItems: PAGE_SIZE });
  const owned = usePaginatedQuery(api.supplierRelationships.vehicles, allowed ? { orgId, supplierId, kind: "OWNED" } : "skip", { initialNumItems: PAGE_SIZE });
  if (!allowed) return null;
  return <SupplierRelationshipsView sourced={{ rows: sourced.results, status: sourced.status, loadMore: sourced.loadMore }} owned={{ rows: owned.results, status: owned.status, loadMore: owned.loadMore }} />;
}

export function SupplierRelationshipsError() {
  const translate = useTranslate();
  return <p role="alert" className="font-bold">{translate("SuppliersRelationshipsError")}</p>;
}

export function SupplierRelationshipsSection(props: Readonly<{ orgId: Id<"organizations">; supplierId: Id<"suppliers"> }>) {
  return <QueryErrorBoundary key={`${props.orgId}:${props.supplierId}`} render={() => <SupplierRelationshipsError />}><RelationshipsBody {...props} /></QueryErrorBoundary>;
}
