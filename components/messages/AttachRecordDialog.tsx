"use client";
import { useState, type RefObject } from "react";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { parseDealNumberQuery } from "@/convex/utils/dealNumberFormat";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ChoiceField, FindField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { recordName } from "./RecordLink";
import type { Attached } from "./unsentMessages";

export type AttachKind = "vehicle" | "customer" | "deal";
type OrgId = Id<"organizations">;
type Found = Attached & { detail?: string };

const TEXTS = {
  vehicle: { kind: "TalkKindCar", label: "TalkFindCar", hint: "WorkFindCar" },
  customer: { kind: "TalkKindCustomer", label: "TalkFindCustomer", hint: "WorkFindCustomer" },
  deal: { kind: "TalkKindDeal", label: "TalkFindDeal", hint: "TalkFindDealHint" },
} as const;

/**
 * What to call something chosen earlier. Its name was kept in this tab, so once this person may no longer
 * see such records the name is not shown either.
 */
export function attachedName(t: (key: string) => string, kinds: readonly AttachKind[], { record, name }: Attached): string {
  const kind = record.kind === "vehicle" || record.kind === "customer" ? record.kind : "deal";
  return kinds.includes(kind) ? name : t("TalkAttachHidden");
}

/** What the server finds for these words. A deal is found by its number only. */
function useFound(orgId: OrgId, kind: AttachKind, words: string): Found[] | undefined {
  const { t } = useLanguage();
  const asks = (one: AttachKind) => kind === one && words !== "";
  const isDealNumber = parseDealNumberQuery(words) !== null;
  const cars = useQuery(api.vehicles.selectorOptions, asks("vehicle") ? { orgId, search: words } : "skip");
  const customers = useQuery(api.customers.selectorOptions, asks("customer") ? { orgId, search: words } : "skip");
  const matches = useQuery(api.search.globalSearch, asks("deal") && isDealNumber ? { orgId, query: words } : "skip");
  if (kind === "vehicle")
    return cars?.map(({ _id, year, make, model, vin }) => ({
      record: { kind: "vehicle", id: _id },
      name: `${year} ${make} ${model}`,
      detail: vin,
    }));
  if (kind === "customer")
    return customers?.map(({ _id, firstName, lastName, phone }) => ({
      record: { kind: "customer", id: _id },
      name: `${firstName} ${lastName}`.trim(),
      detail: phone,
    }));
  if (!isDealNumber) return [];
  return matches?.deals.map((deal) => ({
    record: deal.kind === "sale" ? { kind: "sale", id: deal.id } : { kind: "application", id: deal.id },
    name: recordName(t, { dealNumber: deal.dealNumber }),
    detail: t(deal.kind === "sale" ? "DealKindCash" : "DealKindFinanced"),
  }));
}

function Finder({ orgId, kind, onChoose }: Readonly<{ orgId: OrgId; kind: AttachKind; onChoose: (attached: Attached) => void }>) {
  const { t } = useLanguage();
  const [asked, setAsked] = useState("");
  const found = useFound(orgId, kind, asked);
  return (
    <FindField
      required
      label={t(TEXTS[kind].label)}
      placeholder={t(TEXTS[kind].hint)}
      chosen={null}
      onChoose={(match) => {
        const one = found?.find(({ record }) => record.id === match?.id);
        if (one) onChoose({ record: one.record, name: one.name });
      }}
      asked={asked}
      onAsk={setAsked}
      found={found?.map(({ record, name, detail }) => ({ id: record.id, name, detail }))}
    />
  );
}

/** Finds a car, a customer or a deal to go with the message. Pressing one adds it. */
export function AttachRecordDialog({ orgId, kinds, onChoose, onClose, returnTo }: Readonly<{
  orgId: OrgId;
  /** Those this person may see. The server checks it again. */
  kinds: readonly AttachKind[];
  onChoose: (attached: Attached) => void;
  onClose: () => void;
  /** Where the keyboard goes once something is chosen, since the button that opened this is then gone. */
  returnTo: RefObject<HTMLElement | null>;
}>) {
  const { t } = useLanguage();
  const [kind, setKind] = useState(kinds[0]);
  return (
    <WorkDialog title={t("TalkAttachTitle")} note={t("TalkAttachNote")} onClose={onClose} returnTo={returnTo}>
      <div className="grid gap-4">
        {kinds.length > 1 && (
          <ChoiceField
            label={t("TalkAttachWhat")}
            value={kind}
            onChange={setKind}
            options={kinds.map((one) => [one, t(TEXTS[one].kind)] as const)}
          />
        )}
        <LoadBoundary key={kind} failed={t("TalkFindFailed")}>
          <Finder orgId={orgId} kind={kind} onChoose={onChoose} />
        </LoadBoundary>
      </div>
    </WorkDialog>
  );
}
