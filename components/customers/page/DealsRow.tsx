import type { ReactNode } from "react";
import Link from "next/link";
import { dealHref } from "@/components/customers/customerView";
import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { isolated, money } from "@/components/vehicles/list/lotWords";
import { Part } from "@/components/vehicles/page/CarBones";
import { dateText, ready } from "@/components/vehicles/page/carPage";
import { Record, RecordList, Records } from "@/components/vehicles/page/Records";
import { interpolate } from "@/lib/i18n/interpolate";
import { translateWorkflowStatus } from "@/lib/i18n/statusLabels";
import { realName, type CustomerPageProps } from "./customerPageView";
import type { CustomerFacts, CustomerRelations } from "./useCustomerReads";

type Deals = NonNullable<CustomerFacts["deals"]>;
type Sales = CustomerRelations["sales"];

/** The deals that are not one of the sales listed under them. */
const besides = (deals: Deals, sales: Sales | undefined) =>
  deals.rows.filter((deal) => !(deal.kind === "SALE" && sales?.some((sale) => sale._id === deal.id)));

function ToDeal({ href, children }: Readonly<{ href: string; children: ReactNode }>) {
  return (
    <Link prefetch={false} href={href} className="inline-flex min-h-11 items-center underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-(--show-accent-text)">
      {children}
    </Link>
  );
}

/** Every deal and sale, each a link to its own page. Nothing about a deal is changed from here. */
export function DealsRow({ orgId, access, said, parts }: CustomerPageProps) {
  const { t } = said;
  if (!access.deals) return null;
  const deals = ready(parts.facts)?.deals;
  const sales = ready(parts.relations)?.sales;
  const count = deals && sales ? besides(deals, sales).length + sales.length : null;
  const summary =
    count === null ? null : !deals?.complete ? t("OneFolkMaybeMore") : count === 0 ? t("OneFolkNoDeals") : counted(said, "OneFolkDealCount", count);
  return (
    <ClosedRow title={t("OneFolkRowDeals")} summary={summary}>
      <Part read={parts.facts}>
        {({ deals: read }) => {
          if (!read) return null;
          const rows = besides(read, sales);
          // "No deals yet" waits for the sales under this part: a sale is a deal too.
          if (rows.length === 0 && read.complete && sales?.length !== 0) return null;
          return (
            <Records title={t("OneFolkRowDeals")} empty={rows.length === 0 ? t("OneFolkNoDeals") : undefined} note={!read.complete && t("OneFolkDealsCut")}>
              <RecordList>
                {rows.map((deal) => (
                  <Record
                    key={deal.id}
                    title={
                      <ToDeal href={dealHref(orgId, deal)}>
                        <bdi>{deal.vehicle ?? t("OneFolkRowDeals")}</bdi>
                      </ToDeal>
                    }
                    side={t(deal.open ? "OneFolkDealIsOpen" : "OneFolkDealIsClosed")}
                    about={[translateWorkflowStatus(deal.status, t), deal.dealNumber ? interpolate(t("FolkDealNumber"), { number: isolated(String(deal.dealNumber)) }) : null]}
                  />
                ))}
              </RecordList>
            </Records>
          );
        }}
      </Part>
      <Part read={parts.relations}>
        {({ sales: sold }) => (
          <Records title={t("OneFolkSales")} empty={sold.length === 0 ? t("OneFolkNoSales") : undefined}>
            <RecordList>
              {sold.map((sale) => {
                const seller = realName(sale.salespersonName);
                return (
                  <Record
                    key={sale._id}
                    title={
                      <ToDeal href={dealHref(orgId, { kind: "SALE", id: sale._id })}>
                        <bdi>{realName(sale.vehicleDesc) ?? t("OneFolkSales")}</bdi>
                      </ToDeal>
                    }
                    side={translateWorkflowStatus(sale.status, t)}
                    about={[
                      typeof sale.salePrice === "number" && interpolate(t("OneFolkSoldAt"), { amount: money(said, sale.salePrice) }),
                      seller && interpolate(t("OneFolkSeller"), { who: isolated(seller) }),
                      dateText(said, sale.saleDate),
                    ]}
                  />
                );
              })}
            </RecordList>
          </Records>
        )}
      </Part>
    </ClosedRow>
  );
}
