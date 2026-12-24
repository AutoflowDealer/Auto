import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { isolated, money } from "@/components/vehicles/list/lotWords";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Part } from "./CarBones";
import { dateText, isCut, live, ready, wordFor, type CarPageProps } from "./carPage";
import { Record, RecordList, Records } from "./Records";
import type { CarRelations } from "./useCarReads";

type RowProps = CarPageProps & Readonly<{ relations: CarRelations }>;

function Orders({ access, said, relations, open }: RowProps) {
  const { t } = said;
  const orders = live(relations.workOrders);
  return (
    <Records
      title={t("CarOrders")}
      action={
        <button type="button" aria-haspopup="dialog" onClick={() => open({ kind: "order", workOrder: null })} className={cn(outlineButton, "px-4")}>
          {t("NewWorkOrder")}
        </button>
      }
      empty={orders.length === 0 ? t("CarNoOrders") : undefined}
    >
      <RecordList>
        {orders.map((order) => (
          <Record
            key={order._id}
            title={<bdi>{order.title}</bdi>}
            // Absent for someone who may not see it. Then nothing stands in its place.
            side={!access.cost || order.totalCost === undefined ? undefined : money(said, order.totalCost)}
            about={[wordFor(said, "CarOrder", order.status), dateText(said, order._creationTime), ...order.tasks.map(({ description }) => description)]}
          >
            {/* Its form saves the amounts it shows, so without them it would save them empty. */}
            {access.cost && order.totalCost !== undefined && (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={interpolate(t("CarOpenOrder"), { title: isolated(order.title) })}
                onClick={() => open({ kind: "order", workOrder: order })}
                className={cn(outlineButton, "mt-2 px-4")}
              >
                {t("CarOpenOrderShort")}
              </button>
            )}
          </Record>
        ))}
      </RecordList>
    </Records>
  );
}

function Tasks({ said, relations }: RowProps) {
  const { t } = said;
  const tasks = live(relations.tasks);
  return (
    <Records title={t("CarTasks")} empty={tasks.length === 0 ? t("CarNoTasks") : undefined} note={isCut("tasks", relations.tasks) && t("CarNotAllShown")}>
      <RecordList>
        {tasks.map((task) => (
          <Record
            key={task._id}
            title={<bdi>{task.title}</bdi>}
            side={wordFor(said, "CarTask", task.status)}
            about={[
              task.assignedUserName && task.assignedUserName !== "Unknown" && interpolate(t("CarWith"), { who: isolated(task.assignedUserName) }),
              interpolate(t("CarDue"), { date: dateText(said, task.dueDate) }),
              task.description,
            ]}
          />
        ))}
      </RecordList>
    </Records>
  );
}

/** Work on the car. What it cost shows only to whoever the server sends it to. */
export function RepairsRow(props: CarPageProps) {
  const { access, said, parts } = props;
  const { t, locale } = said;
  if (!access.orders && !access.tasks) return null;
  const relations = ready(parts.relations);
  const summary = relations && [
    ...(access.orders ? [counted(said, "CarOrderCount", live(relations.workOrders).length)] : []),
    ...(access.tasks && !isCut("tasks", relations.tasks) ? [counted(said, "CarTaskCount", live(relations.tasks).length)] : []),
  ].join(locale === "ar" ? "، " : ", ");
  return (
    <ClosedRow title={t("CarRowRepairs")} summary={summary}>
      <Part read={parts.relations}>
        {(data) => (
          <>
            {access.orders && <Orders {...props} relations={data} />}
            {access.tasks && <Tasks {...props} relations={data} />}
          </>
        )}
      </Part>
    </ClosedRow>
  );
}
