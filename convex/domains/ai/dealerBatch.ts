import { api } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { getOrgCurrency } from "../../accounting/workflowHooks";
import { requireOwnedRow, requireTenantAuth } from "../../utils/tenancy";
import { PERMISSIONS as P, type Permission } from "../../utils/permissions";
import { formatDealNumber } from "../../utils/dealNumberFormat";
import { resolveDealNumber } from "../../utils/dealNumber";
import { activeEmployee, words } from "./assistantScope";
import { dealershipToday } from "./expenseProposalRequest";
import { isAiDraftEnabledForOrg } from "./settings";
import { allowedInSpokenList, ambiguousQuantity, billDescription, clauses, parseItem, spokenExpense, type Item } from "./dealerBatchInput";

type Org = Id<"organizations">;
type Step = { line: string; facts: unknown; execute?: (key: string) => Promise<unknown> };
type Review = { kind: "review"; proposalId: Id<"aiAssistantProposals">; text: string; batch: true };
type Notice = { kind: "blocked" | "done" | "cancelled"; text: string };
export type BatchReply = Review | Notice;
export const BATCH_MODEL = "local-list-v1";
const lineSafe = (text: string) => text.length <= 140 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(text);
const collectible = (status: Doc<"receivables">["status"]) =>
  ["OPEN", "PARTIALLY_PAID", "OVERDUE", "RESCHEDULED"].includes(status);
const titleOf = (s: string) => words(s).replace(/\s+/gu, " ");
function failed(ar: boolean, count: number, index?: number): Notice {
  const head = index === undefined
    ? (ar ? "تعذّر التحقق من القائمة. راجع التفاصيل والصلاحيات." : "Check the list, details and permissions.")
    : (ar ? "راجع البند " + index + " والمبلغ والتاريخ وطريقة الدفع والتصنيف." :
      "Check item " + index + ", amount, date, payment method and category.");
  return { kind: "blocked", text: head + "\n" + (ar ? "لم يُحفظ أي بند." : "No items saved.") +
    (count > 0 && count <= 10 ? "\n" + Array.from({length: count}, (_, i) => (i+1) + (ar ? " · لم يُنفذ" : " · Not executed")).join("\n") : "") };
}
async function info(ctx: MutationCtx, orgId: Org, number: number, ar: boolean): Promise<Step | null> {
  const target = await resolveDealNumber(ctx, orgId, number);
  if (!target) return null;
  const deal = target.kind === "application"
    ? await ctx.runQuery(api.applications.dealCockpit, { orgId, applicationId: target.id })
    : await ctx.runQuery(api.sales.dealCockpit, { orgId, saleId: target.id });
  if (!deal || deal.dealNumber !== number || !deal.customer || !deal.vehicle) return null;
  const customer = await requireOwnedRow(ctx, orgId, "customers", deal.customer.id);
  const vehicle = await requireOwnedRow(ctx, orgId, "vehicles", deal.vehicle.id);
  if (customer.isDeleted || vehicle.isDeleted || !lineSafe(deal.customer.name) || !lineSafe(deal.vehicle.label)) return null;
  return {
    facts: [target, deal.status, deal.updatedAt],
    line: [ar ? "معلومات فقط" : "Information only", formatDealNumber(number), deal.status,
      deal.customer.name, deal.vehicle.label].join(" · "),
  };
}

async function build(ctx: MutationCtx, orgId: Org, items: Item[], ar: boolean, currency: string): Promise<Step[] | number> {
  const steps: Step[] = [];
  const used = new Set<string>();
  const l = (en: string, arabic: string) => ar ? arabic : en;
  // Take the complete bounded set once. A partial page cannot prove a unique title.
  const debts = items.some(x => x.type === "receipt") ?
    await ctx.db.query("receivables").withIndex("by_org", q => q.eq("orgId", orgId)).take(201) : [];
  for (const [i, item] of items.entries()) {
    if (item.type === "info") {
      const view = await info(ctx, orgId, item.number, ar);
      if (!view) return i+1;
      steps.push(view);
      continue;
    }
    const { type, title, amount, method, date } = item;
    const at = Date.parse(date + "T00:00:00Z");
    let bankAccountId: Id<"bankAccounts"> | undefined;
    let name = "";
    if (item.bank) {
      const offered = type === "receipt"
        ? await ctx.runQuery(api.collections.listReceiptBankOptions, { orgId, currency })
        : await ctx.runQuery(api.expenses.listPaymentBankOptions, { orgId });
      const matches = offered.banks.filter(b => words(b.name) === item.bank && b.currency === currency);
      if (offered.truncated || matches.length !== 1 || !lineSafe(matches[0].name)) return i+1;
      bankAccountId = matches[0]._id;
      name = matches[0].name;
    }
    const payment = !method ? l("Unpaid", "بدون دفع") : method === "CASH" ? l("Cash", "نقداً") :
      method === "CARD" ? l("Card", "بطاقة") : l("Bank transfer", "حوالة");
    const details = [amount + " " + currency, date, payment, name].filter(Boolean);
    if (type === "receipt") {
      // Determine uniqueness before eligibility. A sale-linked namesake
      // must never redirect a receipt to a different debt.
      const found = debts.filter(r => !r.isDeleted && collectible(r.status)
        && titleOf(r.title) === title);
      if (!method || debts.length > 200 || found.length !== 1) return i+1;
      const debt = found[0];
      if (debt.saleId) return i+1;
      if (debts.some(d => d._id !== debt._id && !d.isDeleted &&
          collectible(d.status) &&
          titleOf(d.title).startsWith(title + " ") &&
          /^(?:cash|نقدا|نقدي|كاش|bank transfer|card|حوالة|حواله|بطاقة|بطاقه)(?: |$)/u.test(titleOf(d.title).slice(title.length + 1)))) return i+1;
      if (used.has(debt._id) || amount > debt.outstandingAmount || !lineSafe(debt.title)) return i+1;
      used.add(debt._id);
      const customer = await requireOwnedRow(ctx, orgId, "customers", debt.customerId);
      const customerName = (customer.firstName + " " + customer.lastName).trim();
      if (customer.isDeleted || !lineSafe(customerName)) return i+1;
      const args = { orgId, receivableId: debt._id, amount, method, paymentDate: at, bankAccountId };
      // Rebuild these facts at confirmation inside the parent mutation.
      // Only the existing native arguments cross into the payment writer.
      const facts = { ...args, reviewedReceivable: { customerId: debt.customerId, title: debt.title, dueDate: debt.dueDate,
          reviewRevision: debt.reviewRevision ?? 0, outstandingAmount: debt.outstandingAmount, currency, sourceType: debt.sourceType } };
      steps.push({ facts, line: [l("Receipt", "قبض"), customerName, debt.title, ...details,
        l("Receivable", "تحصيل ذمة"), debt.sourceType, l("Outstanding", "المتبقي") + " " + debt.outstandingAmount + " " + currency,
        l("Due", "الاستحقاق") + " " + new Date(debt.dueDate).toISOString().slice(0,10)].join(" · "),
        execute: idempotencyKey => ctx.runMutation(api.collections.recordPayment, { ...args, idempotencyKey }) });
    } else {
      if (!item.category) return i+1;
      const args = { orgId, title, amount, date: at, category: item.category,
        status: type === "paid" ? "PAID" as const : "PENDING" as const, paymentMethod: method ?? undefined, bankAccountId };
      steps.push({ facts: { ...args, expectedCurrency: currency }, line: [type === "paid" ? l("Paid expense", "مصروف مدفوع") : l("Pending expense", "مصروف معلق"),
        title, ...details, ar ? item.categoryAr : item.category].join(" · "),
        execute: idempotencyKey => ctx.runMutation(api.expenses.create, { ...args, idempotencyKey }) });
    }
  }
  return steps;
}

const snapshot = (steps: Step[]) => JSON.stringify(steps.map(s => [s.line, s.facts]));
const summary = (steps: Step[], ar: boolean) =>
  steps.map((step, i) => (i + 1) + ". " + step.line).join("\n") + "\n" +
    (ar ? "لم يُحفظ شيء بعد. اكتب أو قل «اعتمد الكل» أو «إلغاء»." : "Nothing saved yet. Say or type “confirm all” or “cancel”.");
function identity(items: Item[]) {
  return JSON.stringify([items.map(item => item.type === "info" ? ["info", item.number] :
    [item.type, item.type === "receipt" ? item.title : billDescription(item.title),
      item.amount, item.date, item.category, item.method, item.bank])]);
}
function receipt(steps: Step[], ar: boolean): Notice {
  return { kind: "done", text: (ar
    ? "نتيجة الطلب الأصلي. تكرار القائمة خلال ١٠ دقائق من إرسال الطلب الأصلي يعرض هذه النتيجة دون حفظ جديد. لعملية أخرى مطابقة، راجع السجل أولاً ثم استخدم النموذج."
    : "Original request result. Repeating the list within 10 minutes of the original submission shows this receipt without saving again. For a separate identical purchase, check the register first and use the form.") + "\n" +
    steps.map((s,i) => (i+1) + ". " + (s.execute ? (ar ? "تم الحفظ · " : "Saved · ") : "") + s.line).join("\n") };
}
async function replay(ctx: MutationCtx, previous: Doc<"aiAssistantProposals">): Promise<Notice> {
  const saved = previous.conversation;
  if (!saved?.result || saved.state !== "done") throw Error("No receipt");
  const required: unknown = JSON.parse(saved.fields);
  if (!Array.isArray(required) || !required.length || !required.every(p => typeof p === "string" && Object.values(P).includes(p as Permission)))
    throw Error("Invalid receipt");
  await requireTenantAuth(ctx, previous.orgId, required as Permission[]);
  return { kind: "done", text: saved.result };
}

export async function batchPlan(ctx: MutationCtx, orgId: Org, message: string, ar: boolean,
  row?: Doc<"aiAssistantProposals">, command?: string,
  onMatch?: (existing: Doc<"aiAssistantProposals">) => Promise<void>): Promise<BatchReply | { steps: Step[]; message: string; key: string; businessDay: string; required: Permission[]; userId: Id<"users"> } | null> {
  const parts = clauses(message);
  if (!parts) return null;
  if (!parts.length || parts.length > 10 || /[\u202a-\u202e\u2066-\u2069]/u.test(message)) return failed(ar, parts.length);
  const { membership, role, user } = await requireTenantAuth(ctx, orgId);
  if (!activeEmployee(membership, role, user) || !(await isAiDraftEnabledForOrg(ctx, orgId))) throw Error("Unavailable");
  const confirms = ["confirm all","اعتمد الكل","تاكيد الكل","اعتمد الجميع"].includes(command ?? "");
  if (row?.conversation?.state === "done") {
    // A bound resend has no command. A stale confirmation window can submit
    // unrelated text after a lost response. Never attribute the receipt to it.
    const saved = await replay(ctx, row);
    if (command === undefined || confirms) return saved;
    return { kind: "blocked", text: ar
      ? "انحفظت القائمة الأصلية. ما طبّقت الرسالة الجديدة ولا ألغيت القائمة. راجع السجل قبل أي طلب جديد."
      : "The original list was saved. I didn’t apply the new message or cancel the list. Check the register before starting another request." };
  }
  const unclear = parts.findIndex(ambiguousQuantity);
  if (unclear !== -1) {
    const reply = failed(ar, parts.length, unclear + 1);
    const clarify = ar ? "هل هذا عدد أم مبلغ؟ اكتب المبلغ مع العملة." : "Is that a count or an amount? Include the currency with the amount.";
    return { ...reply, text: clarify + "\n" + reply.text };
  }
  const canonical = parts.join(";");
  const recent = row ? [] : await ctx.db.query("aiAssistantProposals").withIndex("by_requester_batch",
    q => q.eq("orgId", orgId).eq("requestedBy", user._id).eq("model", BATCH_MODEL)
      .gt("requestedAt", Date.now() - 600000)).order("desc").take(21);
  const original = recent.find(r => r.message === canonical && r.conversation?.state === "done");
  if (original) {
    const outcome = await replay(ctx, original);
    await onMatch?.(original);
    return outcome;
  }
  const currency = await getOrgCurrency(ctx, orgId);
  const today = await dealershipToday(ctx, orgId, row?.requestedAt ?? Date.now());
  const items: Item[] = [];
  const seen = new Set<string>();
  // Preserve the original request for replay. Only explicit expense clauses
  // expand. Check each other target for ambiguity before matching the list.
  const inputs = parts.map(spokenExpense);
  const spoken = inputs.some((part, index) => part !== parts[index]);
  for (const [i, part] of inputs.entries()) {
    const item = parseItem(part, currency, today);
    if (!item || (spoken && !allowedInSpokenList(part, item)))
      return failed(ar, parts.length, i+1);
    // Without distinct bill references, a change in payment state or bank
    // alone cannot establish that two expenses are different purchases.
    const duplicateKey = item.type === "pending" || item.type === "paid"
      ? JSON.stringify([billDescription(item.title), item.amount, item.date]) : identity([item]);
    if (seen.has(duplicateKey)) return failed(ar, parts.length, i+1);
    seen.add(duplicateKey);
    items.push(item);
  }
  const permissions = new Set<Permission>();
  for (const item of items) {
    if (item.type === "info") permissions.add(P.VIEW_SALES);
    else if (item.type === "receipt") { permissions.add(P.VIEW_FINANCE); permissions.add(P.MANAGE_FINANCE); }
    else { permissions.add(P.CREATE_EXPENSES); if (item.bank) permissions.add(P.VIEW_EXPENSES); }
  }
  await requireTenantAuth(ctx, orgId, [...permissions]);
  const key = identity(items);
  // During the review window a translation can cross midnight. Compare it
  // with the day each original request used, before allowing any new write.
  const keys = new Map([[today, key]]);
  const same: typeof recent = [];
  for (const previous of recent) {
    if (previous.conversation?.state === "cancelled") continue;
    // A later settings change cannot reconstruct the original business day.
    const day = previous.conversation?.businessDay;
    if (!day) return failed(ar, parts.length);
    if (!keys.has(day)) {
      const parsed = inputs.map(part => parseItem(part, currency, day));
      keys.set(day, parsed.every((x): x is Item => x !== null) ? identity(parsed) : "");
    }
    if (previous.message === canonical || previous.conversation?.batchKey === key ||
      previous.conversation?.batchKey === keys.get(day)) same.push(previous);
  }
  if (same.some(r => r.conversation?.state !== "cancelled" && r.requestCurrency !== currency))
    return { kind:"blocked", text:ar ? "تغيّرت العملة. راجع السجل قبل إعادة الطلب." : "Currency changed. Check the register before resubmitting." };
  const completed = same.find(r => r.conversation?.state === "done");
  if (completed) {
    const outcome = await replay(ctx, completed);
    await onMatch?.(completed);
    return outcome;
  }
  if (recent.length > 20) return {kind: "blocked", text: ar
    ? "تعذّر التحقق من الطلبات السابقة. راجع السجل قبل إعادة المحاولة."
    : "Previous results could not be verified. Check the register before trying again."};
  const reuse = same.find(r => r.conversation?.state === "review");
  if (reuse && reuse.conversation?.batchKey !== key) return { kind: "blocked", text: ar
    ? "تغيّر التاريخ أو العملة. راجع القائمة الأصلية قبل الإعادة."
    : "Date or currency changed. Check the original review before trying again." };
  const steps = await build(ctx, orgId, items, ar, currency);
  if (typeof steps === "number") return failed(ar, parts.length, steps);
  if (steps.every(s => !s.execute)) return { kind: "done", text: steps.map(s => s.line).join("\n") };
  if (reuse?.conversation) {
    if (snapshot(steps) === reuse.conversation.snapshot) {
      await onMatch?.(reuse);
      return { kind: "review", batch: true, text: summary(steps, ar), proposalId: reuse._id };
    }
    await ctx.db.patch(reuse._id, { conversation: { ...reuse.conversation, state: "cancelled" } });
  }
  if (!row) return { steps, message: canonical, key, businessDay: today, required: [...permissions], userId: user._id };
  const turn = row.conversation;
  if (turn?.state !== "review" || turn.snapshot !== snapshot(steps)) return failed(ar, parts.length);
  if (!confirms)
    return { kind: "review", batch: true, text: summary(steps,ar), proposalId: row._id };
  // One parent transaction. No catch or partial success between native writers.
  for (const [i, step] of steps.entries()) {
    if (step.execute) await step.execute("assistant-list:" + row._id + ":" + i);
  }
  const outcome = receipt(steps, ar);
  await ctx.db.patch(row._id, { conversation: { ...turn, state: "done", result: outcome.text } });
  return outcome;
}

export async function presentBatch(ctx: MutationCtx, id: Id<"aiAssistantProposals">, steps: Step[], ar: boolean, batchKey: string, businessDay: string, required: Permission[]): Promise<Review> {
  await ctx.db.patch(id, { model: BATCH_MODEL, status: "ready", completedAt: Date.now(),
    conversation: { ar, batchKey, businessDay, fields: JSON.stringify(required), state: "review", snapshot: snapshot(steps) } });
  return { kind: "review", batch: true, text: summary(steps,ar), proposalId: id };
}
