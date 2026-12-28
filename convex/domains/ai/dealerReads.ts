import { calendarDateInTimeZone, getOrgTimeZone, orgDayInstantRange, startOfCalendarDateInZone } from "../../utils/orgBusinessDay";
import { getOrgCurrency } from "../../accounting/workflowHooks";
import { scaleForCurrency } from "../../utils/money";
import { dayStarts } from "../../utils/taskRows";
import { PERMISSIONS } from "../../utils/permissions";
import { api } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { requireTenantAuth } from "../../utils/tenancy";
import { isAiDraftEnabledForOrg } from "./settings";
import { dealershipToday } from "./expenseProposalRequest";
import { activeEmployee, words } from "./assistantScope";

/** Fixed read requests use the same permission-filtered projections as their pages. No provider sees any results. */
export async function readRecords(
  ctx: MutationCtx,
  orgId: Id<"organizations">,
  input: string,
  ar: boolean,
): Promise<{ text: string; listing?: string } | null> {
  const command = words(input).replace(/^(?:show me |show |list |اعرض |ورجيني |فرجيني )/u, "");
  const choices: Record<string, string> = {
    "collections summary": "collections",
    "how much did we collect today": "collections",
    "كم حصلنا اليوم": "collections",
    "ملخص التحصيل": "collections",
    "inventory value": "stock",
    "inventory report": "stock",
    "قيمة المخزون": "stock",
    "التزامات المخزون": "stock",
    "sales report this month": "turnover",
    "sales this month": "turnover",
    "مبيعات الشهر": "turnover",
    "كم مبيعات الشهر": "turnover",
    "expense report this month": "spending",
    "expenses this month": "spending",
    "مصاريف الشهر": "spending",
    "كم مصاريف الشهر": "spending",
    "lead conversion this month": "conversion",
    "تحويل الفرص هذا الشهر": "conversion",
    "tasks today": "today",
    "tasks tomorrow": "tomorrow",
    "overdue tasks": "overdue",
    "my tasks": "tasks",
    مهامي: "tasks",
    المهام: "tasks",
    tasks: "tasks",
    customers: "customers",
    العملاء: "customers",
    الزباين: "customers",
    "available cars": "vehicles",
    السيارات: "vehicles",
    "السيارات المتاحة": "vehicles",
    vehicles: "vehicles",
    "my leads": "leads",
    leads: "leads",
    الفرص: "leads",
    فرصي: "leads",
    sales: "sales",
    المبيعات: "sales",
    expenses: "expenses",
    المصاريف: "expenses",
    المصروفات: "expenses",
    notifications: "notifications",
    اشعاراتي: "notifications",
    الاشعارات: "notifications",
  };
  if (!Object.hasOwn(choices, command)) return null;
  const { user, membership, role } = await requireTenantAuth(ctx, orgId);
  if (!activeEmployee(membership,role,user) || !(await isAiDraftEnabledForOrg(ctx, orgId))) return null;
  const page = { orgId, paginationOpts: { numItems: 6, cursor: null } };
  const lines: string[] = [];
  const label = (en: string, arabic: string) => (ar ? arabic : en);
  let heading: string;
  let listing: string | undefined;
  // Never sum a list page. The native reports decide access, currency units,
  // source-dealer economics, posted recognition, exclusions and read limits.
  const unavailable = label("Unavailable or incomplete", "غير متاح أو غير مكتمل");
  const money = async () => {
    const code = await getOrgCurrency(ctx, orgId);
    return (value: number) => Number.isFinite(value) ? value.toFixed(scaleForCurrency(code)) + " " + code : unavailable;
  };
  const answer = (...rows: string[]) => ({ text: rows.join("\n") });
  const field = (en: string, arabic: string, value: string | number) => label(en, arabic) + " · " + value;
  switch (choices[command]) {
    case "collections": {
      const totals = await ctx.runQuery(api.collections.summary, { orgId });
      const amount = await money();
      const due = (n: number) => totals.incomplete.receivables ? unavailable : amount(n);
      return answer(
        field("Collected today", "تحصيل اليوم", totals.paymentDateUncertain?.collectedToday
          ? label("Incomplete — payment date uncertain", "غير مكتمل — تاريخ الدفع غير مؤكد")
          : totals.incomplete.collectedToday ? unavailable : amount(totals.collectedToday)),
        field("Outstanding", "الذمم القائمة", due(totals.totalOutstanding)),
        field("Overdue", "متأخر", due(totals.overdueOutstanding)),
        field("Due today", "مستحق اليوم", due(totals.dueToday)),
        field("Upcoming cheques", "شيكات قادمة", totals.incomplete.upcomingCheques ? unavailable : amount(totals.upcomingChequeTotal)),
      );
    }
    case "stock": {
      const stock = await ctx.runQuery(api.reports.getInventoryReport, { orgId });
      if (!stock) return null;
      const amount = await money();
      return answer(
        field("Owned vehicles", "المركبات المملوكة", stock.ownedCount),
        field("Owned stock value", "قيمة المخزون المملوك", amount(stock.totalValue)),
        field("Sourced vehicles", "مركبات الأمانة", stock.sourcedCount),
        field("Sourced stock commitments", "التزامات مخزون الأمانة", amount(stock.sourcedCommitment)),
      );
    }
    case "conversion":
    case "spending":
    case "turnover": {
      const now = Date.now();
      const end = await dealershipToday(ctx, orgId, now);
      const start = end.slice(0, 8) + "01";
      const windowLabel = start + " – " + end;
      if (choices[command] === "conversion") {
        // Leads are creation instants, including local hours on the preceding UTC day.
        const zone = await getOrgTimeZone(ctx, orgId);
        const local = calendarDateInTimeZone(zone, now);
        const report = await ctx.runQuery(api.reports.getLeadConversionReport, {
          orgId, startDate: startOfCalendarDateInZone(zone, { ...local, day: 1 }), endDate: orgDayInstantRange(zone, now).end,
        });
        if (report.truncated) return answer(windowLabel, unavailable);
        return answer(windowLabel, field("Leads", "الفرص", report.totalLeads), field("Won", "ناجحة", report.wonLeads),
          field("Conversion", "التحويل", report.overallConversionRate + "%"));
      }
      // Match Reports' inclusive calendar keys for saleDate and expense.date.
      // Moving these to the UTC instant of local midnight loses booked dates.
      const range = { orgId, startDate: Date.parse(start + "T00:00:00Z"), endDate: Date.parse(end + "T23:59:59.999Z") };
      if (choices[command] === "spending") {
        const report = await ctx.runQuery(api.reports.getExpensesReport, range);
        if (!report) return null;
        const amount = await money();
        return answer(windowLabel,
          field("Operational expenses", "المصروفات التشغيلية", amount(report.totalExpenses)),
          field("Posted to expenses", "المرحّل للمصروفات", amount(report.totalPosted)),
          field("Capitalized", "المرسمل", amount(report.totalCapitalized)),
          field("Pending entries", "قيود معلقة", report.pendingEntryCount),
          field("Failed entries", "قيود فاشلة", report.failedEntryCount));
      }
      const report = await ctx.runQuery(api.reports.getSalesAndProfitReport, range);
      if (!report) return null;
      const amount = await money();
      return answer(windowLabel,
        label("Recorded deals only. Excludes pre-system results.", "الصفقات المسجلة فقط، بدون نتائج ما قبل النظام."),
        field("Excluded sales with unknown margins", "مبيعات مستثناة بهامش غير معروف", report.unknownMarginSaleCount),
        field("Recognized revenue", "الإيراد المعترف به", amount(report.totalRevenue)),
        field("Deal costs", "تكاليف الصفقات", amount(report.totalCost)),
        field("Profit before commissions", "الربح قبل العمولات", amount(report.totalProfit)));
    }
    case "today":
    case "tomorrow":
    case "overdue": {
      await requireTenantAuth(ctx, orgId, [PERMISSIONS.VIEW_TASKS]);
      const start = dayStarts(await getOrgTimeZone(ctx, orgId), Date.now());
      const period = choices[command];
      const offset = period === "today" ? 0 : 1;
      const due = period === "today" ? label("My tasks due today", "مهامي اليوم") : label("My tasks due tomorrow", "مهامي بكرا");
      heading = period === "overdue" ? label("My overdue tasks", "مهامي المتأخرة") : due;
      // Apply the business-day range before limiting, even with a backlog.
      const scanned = await ctx.db.query("tasks").withIndex("by_org_assignedTo_status_due", q => {
        const mine = q.eq("orgId", orgId).eq("assignedTo", user._id).eq("status", "PENDING");
        return period === "overdue" ? mine.lt("dueDate", start(0))
          : mine.gte("dueDate", start(offset)).lt("dueDate", start(offset + 1));
      }).take(61);
      const rows = scanned.slice(0, 60).filter(row => !row.isDeleted).slice(0, 6);
      if (rows.length < 6 && scanned.length > 60) return answer(heading, unavailable);
      // A filtered position is never a selection from the unfiltered task list.
      listing = "task-period";
      for (const row of rows) lines.push(row.title + " · " + (await dealershipToday(ctx, orgId, row.dueDate)));
      break;
    }
    case "tasks": {
      heading = label("My open tasks", "مهامي المفتوحة");
      const rows = await ctx.runQuery(api.tasks.list, {
        ...page,
        assignedTo: user._id,
        byDue: true,
        status: "PENDING",
      });
      listing = rows.page.map((row) => row._id).join(".");
      for (const row of rows.page) lines.push(row.title + " · " + (await dealershipToday(ctx, orgId, row.dueDate)));
      break;
    }
    case "vehicles": {
      heading = label("Available cars", "السيارات المتاحة");
      const rows = await ctx.runQuery(api.vehicles.list, { ...page, status: "AVAILABLE" });
      for (const row of rows.page) lines.push([row.make, row.model, row.year, row.color].join(" "));
      break;
    }
    case "customers": {
      heading = label("Customers", "العملاء");
      const rows = await ctx.runQuery(api.customers.list, page);
      for (const row of rows.page) lines.push(row.firstName + " " + row.lastName);
      break;
    }
    case "leads": {
      heading = label("My leads", "فرصي");
      const rows = await ctx.runQuery(api.leads.list, { ...page, assignedUserId: user._id });
      for (const row of rows.page) lines.push(row.customerName + " · " + row.stage);
      break;
    }
    case "sales": {
      heading = label("Sales", "المبيعات");
      const rows = await ctx.runQuery(api.sales.list, page);
      for (const row of rows.page) lines.push([row.vehicleSummary, row.customerName, row.status].join(" · "));
      break;
    }
    case "expenses": {
      heading = label("Expenses", "المصروفات");
      const rows = await ctx.runQuery(api.expenses.list, page);
      for (const row of rows.page) lines.push([row.title, row.amount, row.status].join(" · "));
      break;
    }
    case "notifications": {
      heading = label("My notifications", "إشعاراتي");
      const rows = await ctx.runQuery(api.notifications.list, { orgId });
      listing = rows
        .slice(0, 6)
        .map((row) => row._id)
        .join(".");
      for (const row of rows.slice(0, 6)) lines.push(row.title || row.type || label("Notification", "إشعار"));
      break;
    }
    default:
      return null;
  }
  const title = heading + label(" · first page, up to 6", " · أول صفحة، حتى ٦ نتائج");
  return {
    listing,
    text: [
      title,
      ...(lines.length
        ? lines.map((line, i) => String(i + 1) + ". " + line.slice(0, 200))
        : [label("No visible entries on this page.", "لا توجد نتائج ظاهرة في هذه الصفحة.")]),
    ].join("\n"),
  };
}
