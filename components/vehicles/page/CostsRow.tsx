import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton } from "@/components/page-kit/styles";
import { isolated, money } from "@/components/vehicles/list/lotWords";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Part } from "./CarBones";
import { choiceText, dateText, live, ready, wordFor, type CarPageProps } from "./carPage";
import { LandedCosts, type CostsDraft } from "./LandedCosts";
import { Record, RecordList, Records } from "./Records";
import type { CarRelations } from "./useCarReads";

function Expenses({ said, relations }: CarPageProps & Readonly<{ relations: CarRelations }>) {
  const { t } = said;
  const expenses = live(relations.expenses);
  return (
    <Records title={t("CarExpenses")} empty={expenses.length === 0 ? t("CarNoExpenses") : undefined}>
      <RecordList>
        {expenses.map((expense) => (
          <Record
            key={expense._id}
            title={<bdi>{expense.title}</bdi>}
            // Absent for someone who may not see it. Then nothing stands in its place.
            side={expense.amount === undefined ? undefined : money(said, expense.amount)}
            about={[
              wordFor(said, "CarExpense", expense.status),
              dateText(said, expense.date),
              choiceText(said, "CarCategory", expense.category),
              expense.vendor && interpolate(t("CarVendor"), { vendor: isolated(expense.vendor) }),
              expense.payerName && expense.payerName !== "Unknown" && interpolate(t("CarPaidBy"), { who: isolated(expense.payerName) }),
              expense.notes,
            ]}
          />
        ))}
      </RecordList>
    </Records>
  );
}

/** What was paid on the car. Without the cost permission it holds only the expenses, as the server sends them. */
export function CostsRow({ draft, setDraft, ...props }: CarPageProps & Readonly<{ draft: CostsDraft; setDraft: (draft: CostsDraft) => void }>) {
  const { access, said, car, parts, open } = props;
  const { t } = said;
  if (!access.cost && !access.expenses) return null;
  const relations = ready(parts.relations);
  return (
    <ClosedRow
      title={t(access.cost ? "CarRowCosts" : "CarExpenses")}
      summary={access.expenses && relations && counted(said, "CarExpenseCount", live(relations.expenses).length)}
    >
      {access.correctCost && car.status !== "SOLD" && car.sourceType !== "SOURCED" && (
        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "cost" })} className={cn(outlineButton, "px-4")}>
          {t("CostCorrectionAction")}
        </button>
      )}
      {access.cost && (
        <LoadBoundary failed={t("CarPartFailed")}>
          <LandedCosts {...props} draft={draft} setDraft={setDraft} />
        </LoadBoundary>
      )}
      {access.expenses && <Part read={parts.relations}>{(data) => <Expenses {...props} relations={data} />}</Part>}
    </ClosedRow>
  );
}
