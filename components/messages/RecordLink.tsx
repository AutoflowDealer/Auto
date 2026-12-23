import Link from "next/link";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { formatDealNumber } from "@/convex/utils/dealNumberFormat";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { cn } from "@/lib/utils";

/** The car, customer or deal a message points at, as it is sent. */
export type MessageRecord = NonNullable<FunctionArgs<typeof api.directMessages.sendMessage>["record"]>;
/** The same with its name, as a reader who may see it receives it. */
export type NamedRecord = NonNullable<FunctionReturnType<typeof api.directMessages.listMessages>["page"][number]["record"]>;

const PLACE: Record<NamedRecord["kind"], (id: string) => string> = {
  vehicle: (id) => `vehicles?highlightId=${id}`,
  customer: (id) => `customers?highlightId=${id}`,
  sale: (id) => `sales/${id}/deal`,
  application: (id) => `applications/${id}/deal`,
};

export function recordName(t: (key: string) => string, { label, dealNumber }: Pick<NamedRecord, "label" | "dealNumber">): string {
  if (label) return label;
  const number = formatDealNumber(dealNumber);
  return number ? `${t("TalkDeal")} ${number}` : t("TalkDeal");
}

/** Shown only when the server handed the record out: without permission a message arrives without it. */
export function RecordLink({ orgId, record, className }: Readonly<{ orgId: string; record: NamedRecord; className?: string }>) {
  const { t } = useLanguage();
  return (
    <Link
      prefetch={false}
      href={`/${orgId}/${PLACE[record.kind](record.id)}`}
      className={cn(
        "inline-flex min-h-11 items-center font-bold underline decoration-1 underline-offset-4 hover:decoration-2 focus-visible:outline-2 focus-visible:outline-current",
        className,
      )}
    >
      <bdi>{recordName(t, record)}</bdi>
    </Link>
  );
}
