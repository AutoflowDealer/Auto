import { customerQuoteTotalAmount } from "@/components/customers/customerQuotePresentation";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { isolated, money } from "@/components/vehicles/list/lotWords";
import { Part } from "@/components/vehicles/page/CarBones";
import { dateText, ready } from "@/components/vehicles/page/carPage";
import { Record, RecordList } from "@/components/vehicles/page/Records";
import { translateLeadSourceLabel } from "@/lib/i18n/defaultLabels";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateLeadStage, translateWorkflowStatus } from "@/lib/i18n/statusLabels";
import { realName, type CustomerPageProps } from "./customerPageView";
import type { CustomerRelations } from "./useCustomerReads";

type Event = Readonly<{ id: string; title: string; side: string; about: readonly (string | null | false | undefined)[]; at: number }>;

/** Everything recorded about them, the newest first. Sales and quotes are only for who may see sales. */
function eventsOf({ access, said }: Pick<CustomerPageProps, "access" | "said">, relations: CustomerRelations): Event[] {
  const { t, locale } = said;
  const withWho = (name: string | null | undefined) => {
    const who = realName(name);
    return who ? interpolate(t("OneFolkWith"), { who: isolated(who) }) : null;
  };
  const car = (name: string) => isolated(realName(name) ?? t("OneFolkAnyCar"));
  const events: Event[] = [
    ...relations.leads.map((lead) => ({
      id: lead._id,
      title: interpolate(t("CustomerActivityLeadTitle"), { vehicle: car(lead.vehicleDesc) }),
      side: translateLeadStage(lead.stage, t),
      about: [lead.source && translateLeadSourceLabel(lead.source, locale), withWho(lead.assignedUserName)],
      at: lead.updatedAt ?? lead._creationTime,
    })),
    ...relations.tasks.map((task) => ({
      id: task._id,
      title: interpolate(t("CustomerActivityTaskTitle"), { task: isolated(task.title) }),
      side: translateWorkflowStatus(task.status, t),
      about: [withWho(task.assignedUserName), interpolate(t("OneFolkDue"), { day: dateText(said, task.dueDate) })],
      at: task._creationTime,
    })),
    ...(access.deals ? relations.sales : []).map((sale) => ({
      id: sale._id,
      title: interpolate(t("CustomerActivitySaleTitle"), { vehicle: car(sale.vehicleDesc) }),
      side: translateWorkflowStatus(sale.status, t),
      about: [typeof sale.salePrice === "number" && money(said, sale.salePrice), withWho(sale.salespersonName)],
      at: sale.saleDate,
    })),
    ...(access.deals ? relations.quotes : []).map((quote) => {
      const total = customerQuoteTotalAmount(quote);
      return {
        id: quote._id,
        title: interpolate(t("CustomerActivityQuoteTitle"), { vehicle: car(quote.vehicleDesc) }),
        side: translateWorkflowStatus(quote.status, t),
        about: [total !== undefined && money(said, total)],
        at: quote.createdAt,
      };
    }),
  ];
  return events.sort((first, second) => second.at - first.at);
}

export function HistoryRow({ access, said, parts }: CustomerPageProps) {
  const { t } = said;
  const relations = ready(parts.relations);
  const last = relations && eventsOf({ access, said }, relations)[0];
  const summary = relations && (last ? interpolate(t("OneFolkLast"), { day: dateText(said, last.at) }) : t("OneFolkNoHistory"));
  return (
    <ClosedRow title={t("OneFolkRowHistory")} summary={summary}>
      <Part read={parts.relations}>
        {(read) => {
          const events = eventsOf({ access, said }, read);
          if (events.length === 0) return <p className="text-muted-foreground">{t("OneFolkNoHistory")}</p>;
          return (
            <RecordList>
              {events.map(({ id, title, side, about, at }) => (
                <Record key={id} title={title} side={side} about={[...about, dateText(said, at)]} />
              ))}
            </RecordList>
          );
        }}
      </Part>
    </ClosedRow>
  );
}
