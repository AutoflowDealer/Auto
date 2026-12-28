"use client";
import { useState } from "react";
import { MarketNotice } from "@/components/marketplace/requests/MarketTop";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { useNow } from "@/components/page-kit/When";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { resolveOrgTimeZone } from "@/lib/orgBusinessDay";
import { PERMISSIONS as P } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { ArrivalDialog } from "./ArrivalDialog";
import { CostBackDialog, type SentReceipt } from "./CostBackDialog";
import { OrderLists } from "./OrderLists";
import type { Ask, OrdersPage } from "./OrderRowItem";
import { accountRows, orderRows, type Account, type Cost, type Order } from "./orderRows";
import { OrdersBones, OrdersEmpty, OrdersTop } from "./OrdersTop";
import { nextThing } from "./orderTop";
import type { Said } from "./orderWords";
import { PaySupplierDialog } from "./PaySupplierDialog";
import { SupplierCosts } from "./SupplierCosts";
import { useRetryKeys } from "./useRetryKeys";
import { dataOf, useSourcingReads } from "./useSourcingReads";

/** The window that is open, and its line as it was when it opened. */
type Opened =
  | Readonly<{ kind: "arrive"; line: Order }>
  | Readonly<{ kind: "pay"; line: Account }>
  | Readonly<{ kind: "collect"; line: Cost }>;

/** Cars the dealership gets from other dealers: who waits for which, and what each supplier is owed. */
export function SpecialOrders() {
  const { t } = useLanguage();
  const { activeOrgId } = useOrg();
  const { isLoading, hasPermission } = usePermissions();
  // The amounts here are what cars cost, so the page needs both, and asks for nothing before it knows (SCRUM-902).
  const maySee = hasPermission(P.VIEW_FINANCE) && hasPermission(P.VIEW_COST_PRICE);

  function body() {
    if (!activeOrgId || isLoading) return <OrdersBones />;
    if (!maySee) return <p role="note" className={cn(panel, "px-[18px] py-[22px] font-bold @min-[640px]:p-8")}>{t("SourcingCostAccessRequired")}</p>;
    return <OrdersDesk key={activeOrgId} orgId={activeOrgId} />;
  }
  return (
    <PageFrame className="space-y-7">
      <PageHead title={t("OrdTitle")} note={t("OrdNote")} />
      {body()}
    </PageFrame>
  );
}

function OrdersDesk({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { hasPermission } = usePermissions();
  const settings = useOrgSettings();
  const now = useNow();
  const { orders, accounts, costs } = useSourcingReads(orgId);
  const [opened, setOpened] = useState<Opened | null>(null);
  const retries = useRetryKeys();
  // Receipts that were sent and not answered, by cost. Closing the window does not settle what became of one.
  const [unheard, setUnheard] = useState<Readonly<Record<string, SentReceipt | undefined>>>({});
  // The page waits for both lists once. After that, reading one of them again leaves the other in view.
  const [settled, setSettled] = useState(false);
  if (!settled && settings !== undefined && orders.state !== "loading" && accounts.state !== "loading") setSettled(true);

  const canPay = hasPermission(P.MANAGE_FINANCE);
  const canArrive = hasPermission(P.EDIT_VEHICLES);
  const said: Said = { t, locale, now, currency: settings?.currency ?? "JOD", timeZone: resolveOrgTimeZone(settings?.timezone) };
  const orderList = dataOf(orders);
  const accountList = dataOf(accounts);
  const costList = dataOf(costs);
  const rows = [...orderRows(orderList ?? []), ...accountRows(accountList ?? [])];
  const read = { orders: Boolean(orderList), accounts: Boolean(accountList) };
  const whole = read.orders && read.accounts;

  const orderOf = (key: string) => orderList?.find(({ _id }) => `order:${_id}` === key);
  const accountOf = (key: string) => accountList?.find(({ _id }) => `account:${_id}` === key);
  const costOf = (key: string) => costList?.items.find(({ _id }) => _id === key);
  function onAsk({ kind, key }: Ask) {
    const order = orderOf(key);
    const account = accountOf(key);
    const cost = costOf(key);
    if (kind === "arrive" && order) setOpened({ kind, line: order });
    if (kind === "pay" && account) setOpened({ kind, line: account });
    if (kind === "collect" && cost) setOpened({ kind, line: cost });
  }
  const page: OrdersPage = {
    said,
    canPay,
    canArrive,
    carHref: (id) => (id && hasPermission(P.VIEW_VEHICLES) ? `/${orgId}/vehicles/${id}` : null),
    saleHref: (id) => (id && hasPermission(P.VIEW_SALES) ? `/${orgId}/sales?highlightId=${id}` : null),
    supplierHref: (id) => (id ? `/${orgId}/suppliers/${id}` : null),
    onAsk,
    isUnheard: (id) => Boolean(unheard[id]),
  };
  const shared = { orgId, said, onClose: () => setOpened(null) };

  function failure() {
    const failed = [orders, accounts].find((one) => one.state === "failed");
    const missingOrders = accountList ? "OrdFailOrders" : "OrdFailAll";
    return (
      <MarketNotice text={t(orderList ? "OrdFailAccounts" : missingOrders)}>
        {failed?.state === "failed" ? (
          <button
            type="button"
            onClick={() => [orders, accounts].forEach((one) => one.state === "failed" && one.retry())}
            className={outlineButton}
          >
            {t("WorkRetry")}
          </button>
        ) : (
          <output>{t("WorkLooking")}</output>
        )}
      </MarketNotice>
    );
  }
  function body() {
    if (!settled || (orders.state === "loading" && accounts.state === "loading")) return <OrdersBones />;
    if (!read.orders && !read.accounts) return failure();
    const next = nextThing({ rows, wholeRows: whole, costs, arrivalFirst: canArrive && !canPay });
    const costRow = <SupplierCosts costs={costs} page={page} />;
    if (whole && rows.length === 0) {
      // A cost can be owed also where no order is left, so an empty page still says it, or that it could not be read.
      const hasCosts = costs.state === "failed" || Boolean(costList?.items.length);
      return (
        <>
          {next.kind === "cost" ? <OrdersTop next={next} rows={rows} read={read} page={page} /> : <OrdersEmpty />}
          {hasCosts && <ClosedRows>{costRow}</ClosedRows>}
        </>
      );
    }
    return (
      <>
        {!whole && failure()}
        <OrdersTop next={next} rows={rows} read={read} page={page} />
        <OrderLists rows={rows} read={read} page={page} costs={costRow} />
      </>
    );
  }

  return (
    <>
      {body()}
      {/* Outside the lists: reading one of them again must not close a window with something written in it. */}
      {opened?.kind === "arrive" && (
        <ArrivalDialog
          {...shared}
          opened={opened.line}
          live={{ may: canArrive, isRead: read.orders, line: orderOf(`order:${opened.line._id}`) }}
        />
      )}
      {opened?.kind === "pay" && (
        <PaySupplierDialog
          {...shared}
          retries={retries}
          opened={opened.line}
          live={{ may: canPay, isRead: read.accounts, line: accountOf(`account:${opened.line._id}`) }}
        />
      )}
      {opened?.kind === "collect" && (
        <CostBackDialog
          {...shared}
          unheard={unheard[opened.line._id]}
          onUnheard={(sent) => setUnheard((all) => ({ ...all, [opened.line._id]: sent }))}
          opened={opened.line}
          live={{ may: canPay, isRead: Boolean(costList), line: costOf(opened.line._id) }}
        />
      )}
    </>
  );
}
