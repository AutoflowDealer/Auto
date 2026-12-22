import Link from "next/link";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { OptionalWidgetBoundary } from "@/components/layout/OptionalWidgetBoundary";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { comma } from "./AttentionRow";
import { showroomLinks } from "./links";
import { counted } from "./wording";

type Props = Readonly<{ orgId: Id<"organizations">; customers: boolean; vehicles: boolean }>;

function Unavailable() {
  const { t } = useLanguage();
  return (
    <p className="text-sm text-muted-foreground">
      {t("ShowRecordsToCheck")} {t("FigureUnavailable")}
    </p>
  );
}

function Counts({ orgId, customers, vehicles }: Props) {
  const wording = useLanguage();
  const data = useQuery(api.dashboard.dataQualityStats, { orgId });
  if (data === undefined) return null;
  if (data === null) return <Unavailable />;
  // The counts stay apart: a customer with neither phone nor email is in both, so
  // a total would count them twice. The query answers 0 for records the person may
  // not see, so those are left out here by permission rather than by their zero.
  const parts = [
    {
      href: showroomLinks.customers(orgId),
      facts: customers
        ? [
            data.customersMissingPhone > 0 && counted(wording, "ShowNoPhone", data.customersMissingPhone),
            data.customersMissingEmail > 0 && counted(wording, "ShowNoEmail", data.customersMissingEmail),
          ].filter(Boolean)
        : [],
    },
    {
      href: showroomLinks.vehicles(orgId),
      facts:
        vehicles && data.vehiclesWithVinWarning > 0
          ? [counted(wording, "ShowVinToCheck", data.vehiclesWithVinWarning)]
          : [],
    },
  ].filter(({ facts }) => facts.length > 0);
  if (parts.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
      <span>{wording.t("ShowRecordsToCheck")}</span>
      {parts.map(({ href, facts }) => (
        <Link
          key={href}
          prefetch={false}
          href={href}
          className="flex min-h-11 items-center underline decoration-(--show-pill) underline-offset-4 hover:text-foreground"
        >
          {facts.join(comma(wording))}
        </Link>
      ))}
    </p>
  );
}

/** One quiet line for records with gaps. Gone when there are none, and unavailable is said, never shown as none. */
export function RecordsToCheck(props: Props) {
  if (!props.customers && !props.vehicles) return null;
  return (
    <OptionalWidgetBoundary widget="dashboard-records-to-check" fallback={<Unavailable />}>
      <Counts {...props} />
    </OptionalWidgetBoundary>
  );
}
