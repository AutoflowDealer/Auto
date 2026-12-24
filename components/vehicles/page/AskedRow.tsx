import { counted } from "@/components/dashboard/showroom/wording";
import Link from "next/link";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { CompleteDriveButton, LogTestDriveButton } from "@/components/test_drives/TestDriveButtons";
import { isolated, money } from "@/components/vehicles/list/lotWords";
import { translateLeadSourceLabel } from "@/lib/i18n/defaultLabels";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Part } from "./CarBones";
import { printContract } from "./CarNow";
import { customerText, dateText, dealLink, isCut, live, ready, wordFor, type CarPageProps } from "./carPage";
import { Record, RecordList, Records } from "./Records";
import type { CarRelations } from "./useCarReads";

type RowProps = CarPageProps & Readonly<{ relations: CarRelations }>;

function Leads({ access, said, relations }: RowProps) {
  const { t } = said;
  const leads = relations.leads ?? [];
  return (
    <Records title={t("CarLeads")} empty={leads.length === 0 ? t("CarNoLeads") : undefined} note={isCut("leads", leads) && t("CarNotAllShown")}>
      <RecordList>
        {leads.map((lead) => (
          <Record
            key={lead._id}
            title={customerText(said, access, lead.customerName)}
            side={wordFor(said, "ProspectStage", lead.stage)}
            about={[
              lead.assignedUserName && lead.assignedUserName !== "Unassigned" && lead.assignedUserName !== "Unknown"
                ? interpolate(t("CarWith"), { who: isolated(lead.assignedUserName) })
                : !lead.assignedUserId && t("CarNobody"),
              lead.source && interpolate(t("CarFrom"), { source: isolated(translateLeadSourceLabel(lead.source, said.locale)) }),
              dateText(said, lead._creationTime),
            ]}
          />
        ))}
      </RecordList>
    </Records>
  );
}

function Drives({ access, said, relations, open }: RowProps) {
  const { t } = said;
  const drives = live(relations.testDrives);
  return (
    <Records
      title={t("CarDrives")}
      action={
        <div className="[&_button]:min-h-11">
          <LogTestDriveButton onClick={() => open({ kind: "drive", testDrive: null })} />
        </div>
      }
      empty={drives.length === 0 ? t("CarNoDrives") : undefined}
    >
      <RecordList>
        {drives.map((drive) => (
          <Record
            key={drive._id}
            title={customerText(said, access, drive.customerName)}
            side={t(drive.endTime ? "CarDrive_BACK" : "CarDrive_OUT")}
            about={[
              drive.salespersonName && drive.salespersonName !== "Unknown" && interpolate(t("CarWith"), { who: isolated(drive.salespersonName) }),
              drive.demoPlateNumber && interpolate(t("CarPlate"), { plate: isolated(drive.demoPlateNumber) }),
              dateText(said, drive.startTime),
              drive.notes,
            ]}
          >
            {!drive.endTime && (
              <div className="[&_button]:min-h-11">
                <CompleteDriveButton onClick={() => open({ kind: "drive", testDrive: drive })} />
              </div>
            )}
          </Record>
        ))}
      </RecordList>
    </Records>
  );
}

function Sales({ orgId, access, said, relations }: RowProps) {
  const { t } = said;
  const sales = relations.sales ?? [];
  return (
    <Records title={t("CarSales")} empty={sales.length === 0 ? t("CarNoSales") : undefined} note={isCut("sales", sales) && t("CarNotAllShown")}>
      <RecordList>
        {sales.map((sale) => (
          <Record
            key={sale._id}
            title={customerText(said, access, sale.customerName)}
            side={sale.salePrice == null ? undefined : money(said, sale.salePrice)}
            about={[
              wordFor(said, "CarSale", sale.status),
              dateText(said, sale.saleDate),
              sale.salespersonName && sale.salespersonName !== "Unknown" && interpolate(t("CarBy"), { who: isolated(sale.salespersonName) }),
            ]}
          >
            {access.sales && (
              <div className="mt-2 flex flex-wrap gap-2">
                <Link href={dealLink(orgId, sale._id)} className={cn(outlineButton, "px-4")}>
                  {t("CarOpenDeal")}
                </Link>
                <button type="button" onClick={() => printContract(orgId, sale._id)} className={cn(outlineButton, "px-4")}>
                  {t("CarPrintContract")}
                </button>
              </div>
            )}
          </Record>
        ))}
      </RecordList>
    </Records>
  );
}

/** Who wanted the car, who drove it and who bought it. Each kind only for whoever may see that kind. */
export function AskedRow(props: CarPageProps) {
  const { access, said, parts } = props;
  const { t } = said;
  if (!access.leads && !access.drives && !access.info) return null;
  const leads = ready(parts.relations)?.leads;
  const many = !leads ? null : isCut("leads", leads) ? interpolate(t("CarPeopleOver"), { n: leads.length }) : counted(said, "CarPeople", leads.length);
  return (
    <ClosedRow title={t("CarRowAsked")} summary={access.leads && many}>
      <Part read={parts.relations}>
        {(relations) => (
          <>
            {access.leads && <Leads {...props} relations={relations} />}
            {access.drives && <Drives {...props} relations={relations} />}
            {access.info && <Sales {...props} relations={relations} />}
          </>
        )}
      </Part>
    </ClosedRow>
  );
}
