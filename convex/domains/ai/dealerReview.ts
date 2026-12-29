import { assertMajorAmountRepresentable } from "../../utils/money";
import { choose } from "./dealerLocal";
import type { FunctionArgs } from "convex/server";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { api } from "../../_generated/api";
import { PERMISSIONS as P } from "../../utils/permissions";
import { requireTenantAuth } from "../../utils/tenancy";
import { addOtherPhoneForms, exactPhoneLookups } from "../../utils/customerPhoneLookups";
import { getOrgCurrency } from "../../accounting/workflowHooks";
import { getOrgTimeZone, startOfCalendarDateInZone } from "../../utils/orgBusinessDay";
import { calculateUnifiedMurabaha } from "../../../lib/financing";
import { calendarDayNumber, decideExpenseOutput } from "./expenseProposal";
import { dealershipToday } from "./expenseProposalRequest";
import { capabilities, parseFields, type Field } from "./dealerFields";
import { activeEmployee, assistantIntent, currencyMatches, listedAction, permitsPaidExtraction, words } from "./assistantScope";
import { mixedFinancingRequest } from "./dealerBatchInput";

type Row = Doc<"aiAssistantProposals">;
type Choice =
  | { kind: "clarify"; field: Field; text: string }
  | { kind: "blocked"; text: string }
  | { kind: "review"; text: string; snapshot: string; execute: () => Promise<unknown> };
async function findCustomer(ctx: MutationCtx, orgId: Id<"organizations">, name: string) {
  if (/^\+?[\d -]{7,20}$/.test(words(name))) {
    const groups = await Promise.all(exactPhoneLookups(ctx, orgId, words(name), 2));
    const matches = new Map(groups.flat().map((c) => [c._id, c]));
    await addOtherPhoneForms(ctx, orgId, words(name), matches, 2);
    return matches.size === 1 ? Array.from(matches.values())[0] : undefined;
  }
  const rows = await ctx.db
    .query("customers")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .take(201);
  if (rows.length > 200) return;
  return choose(
    rows.filter((r) => !r.isDeleted),
    name,
    (r) => r.firstName + " " + r.lastName,
  );
}
export function carName(car: Doc<"vehicles">) {
  return [car.make, car.model, car.year, car.color, car.vin?.slice(-6)].filter(Boolean).join(" ");
}
async function findCar(ctx: MutationCtx, orgId: Id<"organizations">, name: string) {
  const cars = await ctx.db
    .query("vehicles")
    .withIndex("by_org_status", (q) => q.eq("orgId", orgId).eq("status", "AVAILABLE"))
    .take(201);
  if (cars.length > 200) return null;
  return choose(
    cars.filter((c) => !c.isDeleted),
    name,
    carName,
  );
}
export async function prepare(ctx: MutationCtx, row: Row): Promise<Choice> {
  const { orgId, conversation: turn, requestedBy } = row;
  const intent = assistantIntent(row.message);
  if (!turn || !intent) throw Error("Invalid proposal");
  const { user, membership, role } = await requireTenantAuth(ctx, orgId, capabilities[intent].permissions);
  if (user._id !== requestedBy || !activeEmployee(membership,role,user)) throw Error("Unavailable");
  if (["expense","quote","deal"].includes(intent) && (!row.requestCurrency ||
    !currencyMatches(row.message, row.requestCurrency) || row.requestCurrency !== await getOrgCurrency(ctx, orgId)))
    throw Error("Invalid denomination");
  const f = parseFields(intent, turn.fields);
  const l = (en: string, ar: string) => (turn.ar ? ar : en);
  const ask = (field: Field, en: string, ar: string): Choice => ({ kind: "clarify", field, text: l(en, ar) });
  const block = (en: string, ar: string): Choice => ({ kind: "blocked", text: l(en, ar) });
  // An old approval or a field correction must not bypass intake rules.
  // Completed receipts have already returned before rebuilding the review.
  if (intent === "expense" && !permitsPaidExtraction(row.message))
    return block("Include the currency with the amount and try again.", "اكتب المبلغ مع العملة وحاول مرة ثانية.");
  if (intent === "deal" && mixedFinancingRequest(row.message))
    return block("Send the deal separately from other operations.", "أرسل الصفقة بشكل منفصل عن باقي العمليات.");
  const review = (text: string, facts: unknown, execute: () => Promise<unknown>): Choice => ({
    kind: "review",
    text,
    snapshot: JSON.stringify([1, text, facts]),
    execute,
  });
  const limit = () =>
    block(
      "There are too many possible matches. Open the relevant page and use its search filters.",
      "عدد النتائج كبير. افتح الصفحة المطلوبة واستخدم خيارات البحث.",
    );
  const listed = listedAction(row.message);
  if (listed?.type === "notification") {
    const notes = await ctx.runQuery(api.notifications.list, { orgId });
    if (
      turn.state === "reading" &&
      turn.snapshot !==
        notes
          .slice(0, 6)
          .map((note) => note._id)
          .join(".")
    )
      return block("List notifications again.", "اعرض الإشعارات من جديد.");
    const note = notes[listed.index];
    if (!note || note.userId !== user._id || note.orgId !== orgId)
      return block("List notifications again.", "اعرض الإشعارات من جديد.");
    const args = { orgId, notificationId: note._id };
    const label = listed.archive ? l("Archive notification", "أرشفة الإشعار") : l("Mark as read", "تحديد كمقروء");
    return review(
      [label, note.title || note.type, await dealershipToday(ctx, orgId, note._creationTime)].join(" · "),
      [args, note.isRead, listed],
      () =>
        listed.archive
          ? ctx.runMutation(api.notifications.archive, args)
          : ctx.runMutation(api.notifications.markAsRead, args),
    );
  }
  if (listed?.type === "task") {
    const tasks = await ctx.runQuery(api.tasks.list, {
      orgId,
      assignedTo: user._id,
      byDue: true,
      status: "PENDING",
      paginationOpts: { numItems: 6, cursor: null },
    });
    if (turn.state === "reading" && turn.snapshot !== tasks.page.map((task) => task._id).join("."))
      return block("List your tasks again.", "اعرض مهامك من جديد.");
    const task = tasks.page[listed.index];
    if (!task || task.assignedTo !== user._id || task.orgId !== orgId)
      return block("List your tasks again.", "اعرض مهامك من جديد.");
    const date = await dealershipToday(ctx, orgId, task.dueDate);
    const base = { orgId, taskId: task._id };
    if (listed.date) {
      if (calendarDayNumber(listed.date) === null) return block("Check the date.", "راجع التاريخ.");
      const [year, month, day] = listed.date.split("-").map(part => Number(part));
      const dueDate = startOfCalendarDateInZone(await getOrgTimeZone(ctx, orgId), { year, month, day });
      const args = { ...base, dueDate };
      return review(
        [l("Reschedule task", "تأجيل المهمة"), task.title, date, listed.date, l("start of day", "بداية اليوم")].join(
          " · ",
        ),
        [args, task.dueDate],
        () => ctx.runMutation(api.tasks.update, args),
      );
    }
    const args = { ...base, status: listed.status };
    const label = listed.status === "COMPLETED" ? l("Complete task", "إنجاز المهمة") : l("Cancel task", "إلغاء المهمة");
    return review([label, task.title, date].join(" · "), [args, task.dueDate], () =>
      ctx.runMutation(api.tasks.update, args),
    );
  }
  if (intent === "customer") {
    const { firstName, lastName, phone } = f;
    if (!firstName) return ask("firstName", "First name?", "شو الاسم الأول؟");
    if (!lastName) return ask("lastName", "Family name?", "شو اسم العائلة؟");
    if (phone && !/^\+?[\d -]{7,20}$/.test(words(phone))) return ask("phone", "Phone number?", "شو رقم الهاتف؟");
    const args = { orgId, firstName, lastName, phone: phone ? words(phone) : undefined };
    return review([l("New customer", "عميل جديد"), firstName, lastName, phone].filter(Boolean).join(" "), args, () =>
      ctx.runMutation(api.customers.create, args),
    );
  }
  if (intent === "expense") {
    if (
      !/^(pending expense|unpaid expense|مصروف (معلق|غير مدفوع))\s/u.test(words(row.message)) ||
      f.payment === "PAID"
    ) {
      return block(
        "To record a payment, use the payment form. For an unpaid bill start with “pending expense”.",
        "لتسجيل دفعة استخدم نموذج الدفع. للفاتورة غير المدفوعة ابدأ بعبارة «مصروف معلق».",
      );
    }
    if (!f.amount) return ask("amount", "How much is outstanding?", "كم المبلغ المستحق؟");
    const today = await dealershipToday(ctx, orgId, Date.now());
    const decision = decideExpenseOutput(
      { outcome: "expense", amount: f.amount, title: f.title, category: f.category, date: f.date ?? today },
      today,
    );
    if (decision.kind !== "proposal")
      return block("Check the expense details and date.", "راجع تفاصيل المصروف والتاريخ.");
    const { amount, title, date, category } = decision.proposal;
    const currency = await getOrgCurrency(ctx, orgId);
    assertMajorAmountRepresentable(amount, currency, "Amount", 0);
    const args = {
      orgId,
      title,
      amount,
      category,
      date: Date.parse(date + "T00:00:00Z"),
      status: "PENDING" as const,
      idempotencyKey: "assistant:" + row._id,
    };
    return review(
      [l("Unpaid expense · no payment", "مصروف معلق · بدون دفع"), title, amount, currency, category, date].join(" · "),
      { ...args, expectedCurrency: currency },
      () => ctx.runMutation(api.expenses.create, args),
    );
  }
  let employee = user;
  if (f.employee) {
    await requireTenantAuth(ctx, orgId, [P.VIEW_USERS]);
    const members = await ctx.db
      .query("memberships")
      .withIndex("by_org", (q) => q.eq("orgId", orgId))
      .take(61);
    if (members.length > 60) return limit();
    const candidates = await Promise.all(
      members.map(async (member) => {
        const [candidate, assignedRole] = await Promise.all([ctx.db.get(member.userId), ctx.db.get(member.roleId)]);
        return candidate && assignedRole && activeEmployee(member, assignedRole, candidate) ? candidate : null;
      }),
    );
    const found = choose(candidates, f.employee, (u) => u?.name ?? "");
    if (!found) return ask("employee", "Which employee? Send the full name.", "مين الموظف؟ ابعث الاسم الكامل.");
    employee = found;
  }
  const who = employee.name || l("Your account", "حسابك");
  if (intent === "task") {
    const { title, date } = f;
    if (!title) return ask("title", "What is the task?", "شو المهمة؟");
    if (!date || calendarDayNumber(date) === null)
      return ask("date", "Which date? Use YYYY-MM-DD.", "شو تاريخ المهمة؟ اكتب YYYY-MM-DD.");
    const [year, month, day] = date.split("-").map(part => Number(part));
    const dueDate = startOfCalendarDateInZone(await getOrgTimeZone(ctx, orgId), { year, month, day });
    const args = { orgId, title, dueDate, assignedTo: employee._id, status: "PENDING" as const };
    return review(
      [l("New task", "مهمة جديدة"), title, who, date, l("start of day", "بداية اليوم")].join(" · "),
      args,
      () => ctx.runMutation(api.tasks.create, args),
    );
  }
  const customer = await findCustomer(ctx, orgId, f.customer ?? "");
  if (!customer)
    return ask(
      "customer",
      "I need one customer. Send their full name or phone number.",
      "بدي عميل واحد. ابعث الاسم الكامل أو رقم الهاتف.",
    );
  const name = [customer.firstName, customer.lastName, customer.phone?.slice(-4)].filter(Boolean).join(" ");
  if (f.vehicle) await requireTenantAuth(ctx, orgId, [P.VIEW_VEHICLES]);
  const car = f.vehicle ? await findCar(ctx, orgId, f.vehicle) : undefined;
  if (car === null) return limit();
  if (!car && (f.vehicle || intent === "quote" || intent === "deal"))
    return ask(
      "vehicle",
      "Which available car? Send model, year and color or the last six VIN characters.",
      "أي سيارة متاحة؟ ابعث الموديل والسنة واللون أو آخر ست خانات من الشاصي.",
    );
  if (intent === "lead") {
    if (!f.source) return ask("source", "How did the customer reach you?", "من وين وصلنا العميل؟");
    const args = {
      orgId,
      customerId: customer._id,
      assignedUserId: employee._id,
      source: f.source,
      vehicleId: car?._id,
    };
    return review(
      [l("New lead", "فرصة جديدة"), name, who, f.source, car && carName(car)].filter(Boolean).join(" · "),
      args,
      () => ctx.runMutation(api.leads.create, args),
    );
  }
  if (!car) throw Error("Missing vehicle");
  const context = [name, carName(car), who].join(" · ");
  if (!f.mode || !["CASH", "FINANCED"].includes(f.mode)) return ask("mode", "Cash or financed?", "كاش أو تمويل؟");
  const financed = f.mode === "FINANCED";
  if (!financed && /(?:approval|approved|موافق[ةه]|تمويل|اقساط|%|٪)/u.test(words(row.message)))
    return ask(
      "mode",
      "Financing was mentioned. Choose financed or cancel.",
      "انذكر تمويل. اختار تمويل أو ألغِ الطلب.",
    );
  if (!financed && (f.company || f.rate != null || f.approval != null || f.deposit || f.months))
    return ask("mode", "Financing details were supplied. Cash or financed?", "في تفاصيل تمويل. كاش أو تمويل؟");
  const currency = await getOrgCurrency(ctx, orgId);
  const approval =
    f.approval != null
      ? l("Approval mentioned only, not recorded", "الموافقة مذكورة فقط ولن تُسجّل") + " " + f.approval + " " + currency
      : "";
  if (!f.price)
    return ask(
      "price",
      [context, approval, "What is the sale price, separately from approval?"].filter(Boolean).join("\n"),
      [context, approval, "كم سعر البيع غير مبلغ الموافقة؟"].filter(Boolean).join("\n"),
    );
  const base = { orgId, vehicleId: car._id, customerId: customer._id, vehiclePrice: f.price };
  const openDeal = intent === "deal";
  if (openDeal && employee._id !== user._id)
    return block(
      "The salesperson must open their own deal. Ask them to review and start it.",
      "الصفقة بتنفتح باسم الموظف اللي بسجّلها. خلّي موظف المبيعات يراجعها ويفتحها.",
    );
  async function save(args: FunctionArgs<typeof api.quotes.saveQuote>) {
    const quoteId = await ctx.runMutation(api.quotes.saveQuote, args);
    if (!openDeal) return quoteId;
    return await ctx.runMutation(api.applications.createFromQuote, { orgId, quoteId });
  }
  const summary = [
    openDeal
      ? l(
          "Hold this vehicle and open a deal pending documents. No approval, final sale or payment.",
          "حجز السيارة وفتح صفقة بانتظار الأوراق. بدون موافقة أو بيع نهائي أو دفع.",
        )
      : l("Draft quote only · no sale or receipt", "مسودة عرض سعر فقط · بلا بيع أو قبض"),
    context,
    l("Created by ", "باسم ") + (user.name ?? l("your account", "حسابك")),
    employee._id !== user._id ? l("No salesperson reassignment", "لن يتم تغيير موظف المبيعات") : "",
    l("Sale price ", "سعر البيع ") + f.price + " " + currency,
    approval,
  ].filter(Boolean);
  if (!financed) {
    const args = { ...base, mode: "CASH" as const, termMonths: 0, downPayment: 0 };
    return review([...summary, l("Cash", "نقدي")].join("\n"), args, () => save(args));
  }
  const companies = await ctx.db
    .query("financeCompanies")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .take(101);
  if (companies.length > 100) return limit();
  const company = choose(
    companies.filter((c) => c.isActive && !c.deactivatedAt),
    f.company ?? "",
    (c) => c.name,
  );
  if (!company)
    return ask("company", "Which finance company? Send the registered name.", "شو اسم شركة التمويل المسجل؟");
  if (company.adminFees === undefined || (f.rate != null && f.rate !== company.profitRate))
    return block(
      "The rate or fees need checking against the company settings.",
      "راجع النسبة والرسوم مع إعدادات شركة التمويل.",
    );
  if (f.deposit == null || f.deposit >= f.price)
    return ask("deposit", "How much is the down payment?", "كم الدفعة الأولى؟");
  if (!f.months || f.months > company.maxTermMonths) return ask("months", "Term in months?", "كم شهر مدة التمويل؟");
  const statuses = await ctx.db
    .query("orgCustomerStatuses")
    .withIndex("by_org", (q) => q.eq("orgId", orgId))
    .take(101);
  const eligible = statuses.filter(
    (s) => s.isActive && (!company.acceptedStatuses?.length || company.acceptedStatuses.includes(s._id)),
  );
  if (statuses.length > 100 || !eligible.length) return limit();
  const status = choose(eligible, f.eligibility ?? "", (s) => s.label);
  if (!status)
    return ask(
      "eligibility",
      "Customer eligibility? " +
        eligible
          .slice(0, 6)
          .map((s) => s.label)
          .join(" / "),
      "ما صفة العميل؟ " +
        eligible
          .slice(0, 6)
          .map((s) => s.label)
          .join(" / "),
    );
  const args = {
    ...base,
    mode: "CONFIGURED_FINANCE_COMPANY" as const,
    companyId: company._id,
    customerEligibilityStatusIds: [status._id],
    downPayment: f.deposit,
    termMonths: f.months,
  };
  if (company.commission) await requireTenantAuth(ctx, orgId, [P.VIEW_COMMISSIONS]);
  const terms = {
    vehiclePrice: f.price,
    downPayment: f.deposit,
    termMonths: f.months,
    commission: company.commission ?? 0,
    processingFees: company.adminFees,
    annualProfitRate: company.profitRate,
    annualInsuranceRate: company.insuranceRate ?? 0,
    gracePeriodMonths: company.gracePeriodMonths,
    includesCommissionInDebt: company.includesCommissionInDebt ?? false,
  };
  const calc = calculateUnifiedMurabaha(terms);
  summary.push(
    [company.name, status.label, company.profitRate + "%", f.months + l(" months", " شهر")].join(" · "),
    l("Down payment ", "دفعة أولى ") + f.deposit,
    l("Monthly ", "القسط ") + calc.monthlyInstallment,
    l("Fees / commission ", "الرسوم / العمولة ") + terms.processingFees + " / " + terms.commission,
    l("Insurance ", "التأمين ") + terms.annualInsuranceRate + "%",
    l("Contract total ", "إجمالي العقد ") + calc.totalContractValue + " " + currency,
  );
  return review(summary.join("\n"), [args, terms, company.ruleVersion, company.editRevision], () => save(args));
}
