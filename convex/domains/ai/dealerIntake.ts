import { ConvexError } from "convex/values";
import type { MutationCtx } from "../../_generated/server";
import type { Doc, Id } from "../../_generated/dataModel";
import { internal } from "../../_generated/api";
import { getOrgCurrency } from "../../accounting/workflowHooks";
import { requireOwnedRow, requireTenantAuth } from "../../utils/tenancy";
import { ANTHROPIC_DRAFT_MODEL } from "./anthropicAdapter";
import { hasPaymentInstruction, inspectBatch } from "./dealerBatchInput";
import { batchPlan, BATCH_MODEL, presentBatch } from "./dealerBatch";
import { localFields, SALE_MODEL, saleHelp } from "./dealerLocal";
import { authorizeQuestion, eligible, periodFollowUp, QUESTION_MODEL, questionCommand } from "./dealerLanguage";
import { readSealedProviderKey } from "./keyStore";
import { readRecords } from "./dealerReads";
import { isAiDraftEnabledForOrg } from "./settings";
import { dealershipToday, requestExpenseProposalForStaff, EXPENSE_PROPOSAL_EXPIRY_MS } from "./expenseProposalRequest";
import { loadExpenseJobData, type ExpenseJob } from "./expenseProposalJob";
import { activeEmployee, assistantIntent, currencyMatches, notationHelp, permitsPaidExtraction, unsafeNumbers, words, type AssistantIntent } from "./assistantScope";
import { capabilities } from "./dealerFields";
import { prepare } from "./dealerReview";

export type Proposal = Id<"aiAssistantProposals">;
export type Reply =
  | { kind: "blocked" | "done" | "cancelled" | "processing"; text: string; listing?: string }
  | { kind: "clarify" | "review"; batch?: true; proposalId: Proposal; text: string };
export type Start = {
  kind: "read";
  job: Extract<ExpenseJob, { ok: true }>;
  intent: AssistantIntent | "question";
  proposalId: Proposal;
};
export const reviewWindow = 10 * 60_000;
export const expired = (r: Doc<"aiAssistantProposals">) => Date.now() - r.requestedAt >= reviewWindow;

export function unavailable(): never {
  throw new ConvexError("Please review your request and try again.");
}
export function blocked(ar: boolean): Reply {
  return {
    kind: "blocked",
    text: ar
      ? "أقدر أساعدك بعمليات أوتوفلو المسموحة لحسابك فقط. اكتب «مساعدة» للأمثلة."
      : "I can help with AutoFlow operations available to you. Type “help” for examples.",
  };
}
// An amount-only note doesn't authorize a payment method, vehicle link or
// pending expense. Quote the original words instead of interpreting an
// uncertain number. These responses never create a confirmable proposal.
function dictationFeedback(input: string, ar: boolean) {
  if (/[\p{C}<>]/u.test(input)) return null;
  const clean = words(input);
  if (/^[سص]فق[ةه] جديد[ةه] لل(?:عميل|زبون) /u.test(clean) &&
      /تمويل/u.test(clean) && /(?:دفعول|^سفق[ةه] )/u.test(clean)) {
    return {
      intent: "deal" as const,
      text: ar
        ? "هل تقصد فتح صفقة تمويل؟ راجع اسم العميل والسيارة ومبلغ الدفعة الأولى. اكتب «دفعة أولى» ثم المبلغ بالأرقام. لم تُفتح أي صفقة."
        : "Did you mean a new financed deal? Check the customer and vehicle, then write “down payment” and the amount in digits. No deal opened.",
    };
  }
  const expense = /(?:شاي|قهو[ةه]|تصليح|تصلح سيار|بنزين|تنظيف|\b(?:coffee|tea|repairs?|fuel|cleaning)\b)/u;
  if (!expense.test(clean) || hasPaymentInstruction(input)) return null;
  // A recognizer can miss the first currency altogether. A second explicit
  // amount and two expense descriptions still warrant a correction prompt.
  // Never infer digits or turn quoted text into an actionable list.
  const lines = input.trim().replace(/\s+/gu, " ").split(/(?:[,،;؛] ?| )(?:and |و ?)?(?=[\p{L}\p{M}\p{N}]+ (?:دنانير|دينار|dinars?|jod) )/iu);
  const hasAmount = /^[\p{L}\d]+ (?:دينار|دنانير|dinars?|jod)(?: |[,،])/u.test(clean);
  const list = lines.length >= 2 && lines.length <= 10 && lines.every(line =>
    line.length <= 140 && expense.test(words(line)));
  if (!hasAmount && (!list || assistantIntent(input) ||
      /^(?:paid|spent|receipt|received|collect|دفعت|صرفت|قبض|استلمت|سجل|اضف) /u.test(clean))) return null;
  const details = list ? lines.map((line, i) => (i + 1) + ". «" + line.trim() + "»").join("\n") + "\n" : "";
  const uncertain = hasAmount ? "" : (ar ? "المبلغ الأول غير واضح. اكتبه بالأرقام. " : "The first amount is unclear. Enter it in digits. ");
  return {
    intent: "expense" as const,
    text: details + uncertain + (ar
      ? "راجع المبلغ لكل بند وحدّد طريقة الدفع أو اذكر أنه معلّق. لربط التصليح بسيارة محدّدة استخدم نموذج المصروف التفصيلي. لم يُحفظ أي بند."
      : "Check each amount and mark each item as paid with a method or pending. Use the detailed expense form to link a repair to a vehicle. No items saved."),
  };
}

export async function privateRow(ctx: MutationCtx, row: Doc<"aiAssistantProposals">) {
  const orgId = row.orgId;
  const { user, membership, role } = await requireTenantAuth(ctx, orgId);
  if (
    row.requestedBy !== user._id ||
    !row.conversation ||
    !activeEmployee(membership, role, user) ||
    expired(row) ||
    !(await isAiDraftEnabledForOrg(ctx, orgId))
  )
    return unavailable();
  return { ...row, conversation: row.conversation };
}
export async function present(ctx: MutationCtx, row: Awaited<ReturnType<typeof privateRow>>, fields: string): Promise<Reply> {
  const conversation = { ...row.conversation, fields };
  const plan = await prepare(ctx, { ...row, conversation });
  if (row.status === "ready" && row.conversation.state === "reading" && row.model === ANTHROPIC_DRAFT_MODEL)
    await ctx.db.patch(row._id, { model: row.conversation.snapshot });
  if (plan.kind === "blocked") {
    await ctx.db.patch(row._id, {
      status: "not_understood",
      conversation: { ...conversation, state: "cancelled" },
    });
    return plan;
  }
  const snapshot = plan.kind === "review" ? plan.snapshot : plan.field;
  await ctx.db.patch(row._id, {
    status: "ready",
    conversation: { ...conversation, state: plan.kind, snapshot },
  });
  return { kind: plan.kind, text: plan.text, proposalId: row._id };
}
export const receipts: Record<AssistantIntent, [string, string]> = {
  manageTask: ["Task updated.", "تم تعديل المهمة."],
  manageNotification: ["Notification updated.", "تم تعديل الإشعار."],
  deal: [
    "Deal opened, pending documents. No final sale or payment.",
    "انفتحت الصفقة وبانتظار الأوراق. ما تسجّل بيع نهائي أو دفعة.",
  ],
  customer: ["Customer created.", "تمت إضافة العميل."],
  task: ["Task created.", "تمت إضافة المهمة."],
  lead: ["Lead created.", "تمت إضافة الفرصة."],
  quote: ["Draft quote saved. No sale recorded.", "انحفظت مسودة عرض السعر. ما تسجل بيع."],
  expense: ["Unpaid expense recorded.", "تسجّل المصروف المعلق."],
};

async function replayQuestion(
  ctx: MutationCtx, current: Awaited<ReturnType<typeof privateRow>>, message: string,
): Promise<Reply> {
  const { orgId, conversation: turn } = current;
  const { ar } = turn;
  if (current.message !== message.trim() || turn.state !== "reading" || !(await authorizeQuestion(ctx, orgId, message)))
    return blocked(ar);
  const command = questionCommand(message, turn.fields);
  const answer = command && await readRecords(ctx, orgId, command, ar);
  if (answer) return { kind: "done", ...answer };
  return {
    kind: "blocked",
    text: ar ? "ما فهمت المطلوب بالضبط. جرّب تسأل عن قائمة واحدة أو حدّد الفترة." :
      "I couldn’t match that request. Try one list or specify the time period.",
  };
}

// The action and a concurrent retry can arrive in either order. Both must
// recheck the same permission and snapshot before returning a stored review.
export async function replayReview(
  ctx: MutationCtx, current: Awaited<ReturnType<typeof privateRow>>, message: string,
): Promise<Reply> {
  const { orgId, conversation: turn } = current;
  const { ar } = turn;
  if (current.model === QUESTION_MODEL) return await replayQuestion(ctx, current, message);
  const intent = assistantIntent(message);
  if (!intent || current.message !== message.trim()) return blocked(ar);
  await requireTenantAuth(ctx, orgId, capabilities[intent].permissions);
  if (turn.state === "reading" && intent === "expense") return await present(ctx, current, turn.fields);
  if (turn.state === "done") return {kind:"done", text:receipts[intent][ar ? 1 : 0]};
  if (turn.state !== "review" && turn.state !== "clarify") return blocked(ar);
  const plan = await prepare(ctx, current);
  if (plan.kind === "blocked") return plan;
  if (plan.kind !== turn.state || (plan.kind === "review" ? plan.snapshot : plan.field) !== turn.snapshot)
    return blocked(ar);
  return { kind:plan.kind, proposalId:current._id, text:plan.text };
}

export async function beginReview(ctx: MutationCtx, args: {
  orgId: Id<"organizations">; message: string; ar: boolean; listing?: string; requestId?: string;
}): Promise<Start | Reply> {
  const { orgId, message, ar } = args;
  if (message.length > 1000) return blocked(ar);
  if (unsafeNumbers(message)) return notationHelp(ar);
  if (args.requestId !== undefined) {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(args.requestId)) return blocked(ar);
    const {user} = await requireTenantAuth(ctx, orgId);
    const prior = await ctx.db.query("aiAssistantProposals").withIndex("by_assistant_request",
      q => q.eq("orgId", orgId).eq("requestedBy", user._id).eq("requestId", args.requestId)).unique();
    if (prior) {
      const bound = await privateRow(ctx, prior);
      if (bound.conversation.ar !== ar) return blocked(ar);
      if (bound.replayOf && bound.message !== message.trim()) return blocked(ar);
      const current = bound.replayOf
        ? await privateRow(ctx, await requireOwnedRow(ctx, orgId, "aiAssistantProposals", bound.replayOf))
        : bound;
      const turn = current.conversation;
      if (current.status === "pending" && turn.state === "reading" && current.message === message.trim()) {
        if (current.model === QUESTION_MODEL) {
          if (!(await authorizeQuestion(ctx, orgId, message))) return blocked(ar);
        } else await requireTenantAuth(ctx, orgId, capabilities.expense.permissions);
        return {kind:"processing", text: ar ? "الطلب قيد المعالجة. أعد إرسال نفس النص بعد قليل."
          : "Still processing. Send the same message again in a moment."};
      }
      if (current.status !== "ready") return blocked(ar);
      if (current.model === BATCH_MODEL) {
        // A legacy reference stores the wording of the retry, which can
        // differ from the original list. Check it before reusing that list.
        const incoming = inspectBatch(message, ar);
        if (!incoming || turn.state === "cancelled") return blocked(ar);
        if (!bound.replayOf && incoming.parts.join(";") !== current.message) return blocked(ar);
        if (incoming.problem && (bound.replayOf || turn.state !== "done")) return incoming.problem;
        const result = await batchPlan(ctx, orgId, current.message, ar, current);
        return result && "kind" in result ? result : blocked(ar);
      }
      return await replayReview(ctx, current, message);
    }
  }
  // Each duplicate ID points to one original batch or pending extraction.
  // A second wording gets a non-executable pointer with the same expiry,
  // never a fresh financial command. The ordinary rate limits still apply.
  const remember = async (original: Doc<"aiAssistantProposals">) => {
    if (!args.requestId) return;
    const { proposalId } = await requestExpenseProposalForStaff(ctx, { orgId, message }, original.requestedBy);
    await ctx.db.patch(proposalId, {
      requestId:args.requestId, replayOf:original._id, requestedAt:original.requestedAt,
      status:"ready", completedAt:Date.now(), model:"local-list-reference",
      conversation:{ ar, state:"cancelled", fields:"", snapshot:"" },
    });
    await ctx.scheduler.runAt(original.requestedAt + reviewWindow, internal.dealerAssistant.clearReview, {proposalId});
  };
  const feedback = dictationFeedback(message, ar);
  if (feedback) {
    const { membership, role, user } = await requireTenantAuth(ctx, orgId, capabilities[feedback.intent].permissions);
    if (!activeEmployee(membership, role, user) || !(await isAiDraftEnabledForOrg(ctx, orgId))) return blocked(ar);
    return { kind:"blocked", text:feedback.text };
  }
  const question = eligible(message).length > 0;
  const batch = question ? null : await batchPlan(ctx, orgId, message, ar, undefined, undefined, remember);
  if (batch) {
    if ("kind" in batch) return batch;
    const { proposalId } = await requestExpenseProposalForStaff(ctx, { orgId, message: batch.message }, batch.userId);
    if (args.requestId) await ctx.db.patch(proposalId, {requestId:args.requestId});
    await ctx.scheduler.runAfter(reviewWindow, internal.dealerAssistant.clearReview, { proposalId });
    return await presentBatch(ctx, proposalId, batch.steps, ar, batch.key, batch.businessDay, batch.required);
  }
  const records = await readRecords(ctx, orgId, periodFollowUp(message, args.listing) ?? message, ar);
  if (records) return { kind: "done", ...records };
  const intent = question ? null : assistantIntent(message);
  if (!intent) {
    const userId = await authorizeQuestion(ctx, orgId, message);
    if (!userId) return blocked(ar);
    // Resolve lost replies even after remount. Cache only the interpretation,
    // never the employee's records. Recheck access and query fresh on replay.
    const recent = await ctx.db.query("aiAssistantProposals").withIndex("by_requester_batch",
      q => q.eq("orgId", orgId).eq("requestedBy", userId).eq("model", QUESTION_MODEL)
        .gt("requestedAt", Date.now() - reviewWindow)).order("desc").take(21);
    const same = recent.find(row => row.message === message.trim() &&
      (row.status === "pending" || row.status === "ready"));
    if (same) {
      if (same.conversation?.ar !== ar) return blocked(ar);
      await remember(same);
      if (same.status === "ready") return await replayReview(ctx, await privateRow(ctx, same), message);
      return { kind: "processing", text: ar ? "لسّا براجع سؤالك. جرّب نفس السؤال بعد شوي."
        : "Still checking. Try the same question again in a moment." };
    }
    if (recent.length > 20) return blocked(ar);
    const sealedKey = await readSealedProviderKey(ctx, "anthropic");
    if (!sealedKey) return blocked(ar);
    const { proposalId } = await requestExpenseProposalForStaff(ctx, { orgId, message }, userId);
    await ctx.db.patch(proposalId, {
      model: QUESTION_MODEL, requestId: args.requestId,
      conversation: { state: "reading", fields: "", snapshot: "", ar },
    });
    await ctx.scheduler.runAfter(reviewWindow, internal.dealerAssistant.clearReview, { proposalId });
    await ctx.scheduler.runAfter(EXPENSE_PROPOSAL_EXPIRY_MS, internal.aiAssistant.expireExpenseProposal, { proposalId });
    const today = await dealershipToday(ctx, orgId, Date.now());
    return { kind: "read", intent: "question", proposalId, job: { ok: true, message, today, sealedKey } };
  }
  const { user, membership, role } = await requireTenantAuth(ctx, orgId, capabilities[intent].permissions);
  if (!activeEmployee(membership, role, user)) return blocked(ar);
  if (intent === "expense" && !/^(pending expense|unpaid expense|مصروف (معلق|غير مدفوع))\s/u.test(words(message))) {
    return {
      kind: "blocked",
      text: ar ? "افتح نموذج المصروف التفصيلي لتسجيل دفعة." : "Use the detailed expense form to record a payment.",
    };
  }
  if (intent === "manageTask" || intent === "manageNotification") {
    if (!args.listing || args.listing.length > 512)
      return {
        kind: "blocked",
        text: ar ? "اعرض القائمة من جديد قبل ما تختار رقم." : "Show the list again before choosing a number.",
      };
  }
  if (intent === "expense" && !permitsPaidExtraction(message)) return blocked(ar);
  if (["expense","quote","deal"].includes(intent) && !currencyMatches(message, await getOrgCurrency(ctx, orgId))) return blocked(ar);
  if (intent === "expense") {
    // Authorization changes destroy the conversation UI. Reconcile outstanding
    // reads here, in the same transaction that reserves a new provider call.
    // This never returns the previous transcript to a different session.
    if (!(await isAiDraftEnabledForOrg(ctx, orgId))) return blocked(ar);
    const recent = await ctx.db.query("aiAssistantProposals").withIndex("by_requester_batch",
      q => q.eq("orgId", orgId).eq("requestedBy", user._id).eq("model", ANTHROPIC_DRAFT_MODEL)
        .gt("requestedAt", Date.now() - reviewWindow)).order("desc").take(21);
    const pending = recent.find(r => (r.status === "pending" || r.status === "ready") && r.conversation?.state === "reading" &&
      r.message === message.trim());
    if (pending) {
      if (pending.conversation?.ar !== ar) return blocked(ar);
      await remember(pending);
      if (pending.status === "ready") {
        const row = await privateRow(ctx, pending);
        return await replayReview(ctx, row, message);
      }
      return {kind:"processing", text: ar ? "الطلب قيد المعالجة. أعد إرسال نفس النص بعد قليل."
        : "Still processing. Send the same message again in a moment."};
    }
    if (recent.length > 20) return blocked(ar);
  }
  const { proposalId } = await requestExpenseProposalForStaff(ctx, { orgId, message }, user._id);
  if (args.requestId) await ctx.db.patch(proposalId, {requestId:args.requestId});
  await ctx.scheduler.runAfter(reviewWindow, internal.dealerAssistant.clearReview, { proposalId });
  if (intent !== "expense") {
    const local = await localFields(ctx, orgId, intent, message);
    if (!local) {
      await ctx.db.patch(proposalId, {
        status: "not_understood",
        message: "",
        model: "local",
        completedAt: Date.now(),
      });
      return intent === "quote" || intent === "deal" ? saleHelp(ar) : blocked(ar);
    }
    await ctx.db.patch(proposalId, {
      model: intent === "quote" || intent === "deal" ? SALE_MODEL : "local",
      completedAt: Date.now(),
      conversation: {
        state: "reading",
        fields: "{}",
        snapshot: args.listing ?? "",
        ar,
      },
    });
    return await present(
      ctx,
      await privateRow(ctx, await requireOwnedRow(ctx, orgId, "aiAssistantProposals", proposalId)),
      JSON.stringify(local),
    );
  }
  const job = await loadExpenseJobData(ctx, proposalId);
  if (!job.ok) return unavailable();
  await ctx.db.patch(proposalId, {
    conversation: { state: "reading", fields: "", snapshot: "", ar },
  });
  await ctx.scheduler.runAfter(EXPENSE_PROPOSAL_EXPIRY_MS, internal.aiAssistant.expireExpenseProposal, {
    proposalId,
  });
  return { kind: "read", proposalId, job, intent };
}
