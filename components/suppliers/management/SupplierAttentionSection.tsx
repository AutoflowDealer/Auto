"use client";

import { useState } from "react";
import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Money } from "./SupplierStatementMoney";
import { QueryErrorBoundary, useTranslate, loadErrorMessage, SupplierDaysOverdue } from "./shared";

type AttentionPage = FunctionReturnType<typeof api.supplierStatement.attention>;
export type AttentionData = (NonNullable<AttentionPage> & { unlinked: "PRESENT" | "NONE" | "INCOMPLETE" }) | null;
type Kind = "PAYABLE" | "RECEIVABLE" | "RECOVERY";
type Row = NonNullable<AttentionData>["page"][number];
type Scope = { orgId: Id<"organizations">; supplierId: Id<"suppliers"> };
const KIND_KEY = { PAYABLE: "SuppliersStmtKindPayable", RECEIVABLE: "SuppliersStmtKindReceivable", RECOVERY: "SuppliersStmtKindRecovery" } as const;
const STEP_KEY = { T_MINUS_3: "SuppliersStmtAttnStepT3", DUE_DAY: "SuppliersStmtAttnStepDue", OVERDUE_7: "SuppliersStmtAttnStepOverdue7", OVERDUE_WEEKLY: "SuppliersStmtAttnStepWeekly" } as const;
const HELD_KEY = { DISPUTED: "SuppliersStmtAttnHeldDisputed", NO_DUE_DATE: "SuppliersStmtAttnHeldNoDue" } as const;
const INCOMPLETE_KEY = { READ_BUDGET: "SuppliersStmtAttnBudget", SPLIT_REQUIRED: "SuppliersStmtAttnSplit" } as const;

function AttentionItem({ row }: Readonly<{ row: Row }>) {
  const translate = useTranslate();
  const label = row.status === "ALERTING" ? STEP_KEY[row.step] : HELD_KEY[row.heldReason];
  return (
    <li className="min-w-0 border-t py-3">
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4">
        <span className="font-bold">{translate(label)}</span>
        <span className="font-extrabold"><Money minor={row.outstandingMinor} currency={row.currency} /></span>
      </div>
      <p className="text-[0.9375rem] text-muted-foreground">
        {translate("SuppliersStmtDue")}: <bdi>{row.dueDate ?? translate("SuppliersStmtNoDueDate")}</bdi>
        <SupplierDaysOverdue days={row.daysOverdue} />
      </p>
      <p className="break-all text-[0.9375rem] text-muted-foreground">{translate("SuppliersStmtAttnRecord")}: <bdi>{row.id}</bdi></p>
    </li>
  );
}

/** Attention labels and amounts. A page is never presented as a full count or total. */
export function SupplierAttentionView({ data, kind, hasPrevious, onNext, onPrevious }: Readonly<{
  data: AttentionData | undefined; kind: Kind; hasPrevious: boolean; onNext: (cursor: string) => void; onPrevious: () => void;
}>) {
  const translate = useTranslate();
  const title = translate(KIND_KEY[kind]);
  const rows = data?.page ?? [];
  const more = data && !data.isDone && !data.incompleteReason ? data.continueCursor : null;
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h4 className="font-bold">{title}</h4>
      {data === undefined && <output className="block text-muted-foreground">{translate("SuppliersStmtLoading")}</output>}
      {data === null && <p className="text-muted-foreground">{translate("SuppliersStmtAttnRestricted")}</p>}
      {data && (
        <>
          {rows.length === 0 && data.complete && <p className="text-muted-foreground">{translate("SuppliersStmtAttnNone")}</p>}
          <ul>{rows.map((row) => <AttentionItem key={`${row.kind}:${row.id}`} row={row} />)}</ul>
          {!data.complete && (
            <output className="block text-(--show-amber-text)">
              {translate(data.incompleteReason ? INCOMPLETE_KEY[data.incompleteReason] : "SuppliersStmtAttnIncomplete")}
            </output>
          )}
          {data.unlinked === "PRESENT" && <p role="note" className="text-(--show-amber-text)">{translate("SuppliersStmtAttnUnlinked")}</p>}
          {data.unlinked === "INCOMPLETE" && <output className="block text-(--show-amber-text)">{translate("SuppliersStmtAttnUnlinkedIncomplete")}</output>}
          <p className="text-[0.9375rem] text-muted-foreground">{translate("SupAsOf")} <bdi>{data.asOfDate}</bdi></p>
        </>
      )}
      {(hasPrevious || more !== null) && (
        <div className="flex flex-wrap gap-2.5">
          {hasPrevious && <button type="button" className={outlineButton} onClick={onPrevious}>{translate("SuppliersStmtAttnPrevious")}</button>}
          {more !== null && <button type="button" className={outlineButton} onClick={() => onNext(more)}>{translate("SuppliersStmtAttnNext")}</button>}
        </div>
      )}
    </section>
  );
}

function AttentionGroup({ orgId, supplierId, kind, nowMs }: Readonly<Scope & { kind: Kind; nowMs: number }>) {
  const [cursors, setCursors] = useState<string[]>([]);
  const cursor = cursors.at(-1) ?? null;
  const page = useQuery(api.supplierStatement.attention, { orgId, supplierId, kind, nowMs, paginationOpts: { numItems: 25, cursor } });
  const unlinked = useQuery(api.supplierStatement.unlinkedAttention, { orgId, kind });
  const data = page ? { ...page, unlinked: unlinked ?? "INCOMPLETE" } : page;
  return (
    <SupplierAttentionView
      data={data}
      kind={kind}
      hasPrevious={cursors.length > 0}
      onPrevious={() => setCursors((previous) => previous.slice(0, -1))}
      onNext={(nextCursor) => setCursors((previous) => [...previous, nextCursor])}
    />
  );
}

export function SupplierAttentionError({ error }: Readonly<{ error: unknown }>) {
  const translate = useTranslate();
  return <p role="alert" className="font-bold">{loadErrorMessage(error, translate)}</p>;
}

function AttentionBody(props: Readonly<Scope & { enabled: boolean; nowMs: number }>) {
  const translate = useTranslate();
  const { dir } = useLanguage();
  if (!props.enabled) return null;
  const group = (kind: Kind) => (
    <QueryErrorBoundary key={`${props.orgId}:${props.supplierId}:${kind}`} render={(error) => <SupplierAttentionError error={error} />}>
      <AttentionGroup {...props} kind={kind} nowMs={props.nowMs} />
    </QueryErrorBoundary>
  );
  const side = "min-w-0 space-y-5";
  return (
    <div dir={dir} className="min-w-0 space-y-5">
      <p className="text-muted-foreground">{translate("SuppliersStmtAttnEligibility")}</p>
      <div className="grid min-w-0 gap-x-8 gap-y-7 @min-[760px]:grid-cols-2">
        <section aria-label={translate("SuppliersStmtAttnPayableTitle")} className={side}>
          <h3 className="text-lg font-extrabold">{translate("SuppliersStmtAttnPayableTitle")}</h3>
          {group("PAYABLE")}
        </section>
        <section aria-label={translate("SuppliersStmtAttnReceivableTitle")} className={side}>
          <h3 className="text-lg font-extrabold">{translate("SuppliersStmtAttnReceivableTitle")}</h3>
          {group("RECEIVABLE")}
          {group("RECOVERY")}
        </section>
      </div>
    </div>
  );
}

export function SupplierAttentionSection(props: Readonly<Scope & { enabled: boolean; nowMs: number }>) {
  return (
    <QueryErrorBoundary key={`${props.orgId}:${props.supplierId}`} render={(error) => <SupplierAttentionError error={error} />}>
      <AttentionBody {...props} />
    </QueryErrorBoundary>
  );
}
