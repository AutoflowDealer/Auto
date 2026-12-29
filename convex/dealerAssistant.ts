
import { v } from "convex/values";
import { action } from "./_generated/server";

import { internal } from "./_generated/api";
import { internalMutation, mutation } from "./functions";
import { requireOwnedRow, requireTenantAuth } from "./utils/tenancy";
import { beginReview, QUESTION_MODEL, interpretQuestion, replayReview, privateRow, present, expired, reviewWindow, receipts, blocked, unavailable, type Start, type Reply, batchPlan, BATCH_MODEL, assistantIntent, cancelsReview, words, type AssistantIntent, capabilities, extract, parseFields, validCorrection, type Field, prepare } from "./domains/ai";

const replyValidator = v.union(
  v.object({
    kind: v.union(v.literal("blocked"), v.literal("done"), v.literal("cancelled"), v.literal("processing")),
    text: v.string(), listing: v.optional(v.string()),
  }),
  v.object({
    kind: v.union(v.literal("clarify"), v.literal("review")),
    text: v.string(), proposalId: v.id("aiAssistantProposals"), batch: v.optional(v.literal(true)),
  }),
);
const startArgs = {
  orgId: v.id("organizations"),
  message: v.string(),
  ar: v.boolean(),
  listing: v.optional(v.string()),
  requestId: v.optional(v.string()),
};
// Expiry is enforced even if a scheduled cleanup is delayed. Preserve outcome
// and usage metadata while discarding the message and editable review data.
export const clearReview = internalMutation({
  args: { proposalId: v.id("aiAssistantProposals") },
  handler: async (ctx, { proposalId }) => {
    const row = await ctx.db.get(proposalId);
    if (!row?.conversation || !expired(row) || !row.message) return;
    await ctx.db.patch(proposalId, {
      message: "",
      conversation: {
        ar: row.conversation.ar,
        state: row.conversation.state === "done" ? "done" : "cancelled",
        fields: "", snapshot: "",
      },
    });
  },
});
export const begin = internalMutation({
  args: {
    orgId: v.id("organizations"),
    message: v.string(),
    ar: v.boolean(),
    listing: v.optional(v.string()),
    requestId: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Start | Reply> => {
    await requireTenantAuth(ctx, args.orgId);
    return await beginReview(ctx, args);
  },
});
export const finish = internalMutation({
  args: {
    orgId: v.id("organizations"),
    proposalId: v.id("aiAssistantProposals"),
    result: v.union(
      v.null(),
      v.object({
        fields: v.string(),
        model: v.string(),
        inputTokens: v.number(),
        outputTokens: v.number(),
      }),
    ),
  },
  // The action supplies the id from begin, never one supplied by the browser.
  // Complete the private job independently of permission to *read* its result.
  returns: v.boolean(),
  handler: async (ctx, args) => {
    const row = await requireOwnedRow(ctx, args.orgId, "aiAssistantProposals", args.proposalId);
    if (expired(row) || row.status !== "pending" || row.conversation?.state !== "reading" || row.replayOf)
      return false;
    if (!args.result) {
      await ctx.db.patch(row._id, {
        status: "failed", failureReason: "invalid_output", completedAt: Date.now(),
      });
      return false;
    }
    const { fields, model, ...usage } = args.result;
    // Keep the configured model index stable across provider version aliases.
    // The review replaces this temporary snapshot with the approved terms.
    await ctx.db.patch(row._id, {
      ...usage, status: "ready", completedAt: Date.now(),
      conversation: { ...row.conversation, fields, snapshot: model },
    });
    return true;
  },
});
export const readExtraction = internalMutation({
  args: { orgId: v.id("organizations"), proposalId: v.id("aiAssistantProposals") },
  returns: replyValidator,
  handler: async (ctx, args): Promise<Reply> => {
    const row = await privateRow(ctx, await requireOwnedRow(ctx, args.orgId, "aiAssistantProposals", args.proposalId));
    if (row.status !== "ready" || row.replayOf || (row.model !== QUESTION_MODEL && assistantIntent(row.message) !== "expense")) return unavailable();
    return await replayReview(ctx, row, row.message);
  },
});
export const send = action({
  args: startArgs,
  returns: replyValidator,
  handler: async (ctx, args): Promise<Reply> => {
    let reading = false;
    try {
      const start: Start | Reply = await ctx.runMutation(internal.dealerAssistant.begin, args);
      if (start.kind !== "read") return start;
      reading = true;
      const readingJob = start.intent === "question" ? interpretQuestion(start.job) : extract(start.job, start.intent);
      const result = await readingJob.catch((e: unknown) => {
        console.error("Assistant extraction failed", e instanceof Error ? e.name : "unknown");
        return null;
      });
      const stored = await ctx.runMutation(internal.dealerAssistant.finish, {
        orgId: args.orgId,
        proposalId: start.proposalId,
        result,
      });
      if (!stored) return blocked(args.ar);
      return await ctx.runMutation(internal.dealerAssistant.readExtraction, {
        orgId: args.orgId, proposalId: start.proposalId,
      });
    } catch (e) {
      console.error("Assistant request failed", e instanceof Error ? e.name : "unknown");
      // A provider request may have completed while the final mutation's
      // response was lost. Preserve the caller's id for a read-only replay.
      if (reading && args.requestId) return {
        kind: "processing",
        text: args.ar ? "تعذّر التحقق من الطلب. أعد نفس النص للتحقق أو قل إلغاء."
          : "Request unverified. Send the same text to check it or say Cancel.",
      };
      return {
        kind: "blocked",
        text: args.ar
          ? "تعذّر تنفيذ الطلب. راجع صلاحياتك وحاول لاحقاً."
          : "Couldn’t process this request. Check your access or try again later.",
      };
    }
  },
});

function fieldValue(key: Field, command: string) {
  const answer = words(command);
  if (["price", "amount", "deposit", "months", "rate", "approval"].includes(key))
    return /^[0-9٠-٩]+(?:[.٫][0-9٠-٩]{1,3})?$/u.test(command.trim()) ? Number(answer.replace("٫", ".")) : null;
  if (key === "mode")
    return /^(cash|كاش|نقدي)$/.test(answer) ? "CASH" : /^(financed|تمويل|تقسيط)$/.test(answer) ? "FINANCED" : null;
  return command.trim();
}

const names: Record<Field, string> = {
  price: "السعر",
  approval: "الموافقة",
  date: "التاريخ",
  employee: "الموظف",
  customer: "العميل",
  title: "العنوان",
  source: "المصدر",
  vehicle: "السيارة",
  company: "الشركة",
  rate: "النسبة",
  months: "المدة",
  eligibility: "الصفة",
  mode: "النوع",
  deposit: "الدفعة",
  firstName: "الاسم",
  lastName: "العائلة",
  phone: "الهاتف",
  amount: "المبلغ",
  category: "التصنيف",
  payment: "الدفع",
};
function correction(input: string, intent: AssistantIntent) {
  const text = input.trim();
  const prefix = /^(?:change|edit|عدل|غير)\s+/iu.exec(text);
  if (!prefix) return;
  const body = text.slice(prefix[0].length);
  const separator = /=| to | الى | إلى /iu.exec(body);
  if (!separator || /[\r\n\u2028\u2029]/u.test(body)) return;
  const key = words(body.slice(0, separator.index));
  const answer = body.slice(separator.index + separator[0].length).trim();
  const field = capabilities[intent].fields.find((k) => [words(k), words(names[k])].includes(key));
  if (field && answer && !["category", "payment"].includes(field)) return { field, answer };
}
export const confirm = mutation({
  returns: replyValidator,
  args: {
    orgId: v.id("organizations"),
    proposalId: v.id("aiAssistantProposals"),
    command: v.string(),
  },
  handler: async (ctx, args): Promise<Reply> => {
    try {
      const owned = await requireOwnedRow(ctx, args.orgId, "aiAssistantProposals", args.proposalId);
      const row = await privateRow(ctx, owned);
      if (row.replayOf || row.conversation.state === "reading") return unavailable();
      const turn = row.conversation;
      const ar = turn.ar;
      const command = words(args.command);
      const cancel = cancelsReview(command);
      if (turn.state === "cancelled" && cancel && row.status === "ready" && args.command.length <= 100) {
        return { kind:"cancelled", text: row.model === BATCH_MODEL
          ? (ar ? "ألغيت القائمة. لم يُحفظ أي بند." : "Cancelled. No items saved.") : (ar ? "ألغيت الطلب." : "Cancelled.") };
      }
      if (row.model === BATCH_MODEL) {
        if (row.status !== "ready" || !command || args.command.length > 100 || turn.state === "cancelled")
          return unavailable();
        if (turn.state === "review" && cancel) {
          await ctx.db.patch(row._id, { conversation: { ...turn, state: "cancelled" } });
          return { kind: "cancelled", text: ar ? "ألغيت القائمة. لم يُحفظ أي بند." : "Cancelled. No items saved." };
        }
        const batch = await batchPlan(ctx, args.orgId, row.message, ar, row, command);
        if (!batch || !("kind" in batch)) return unavailable();
        if (turn.state === "review" && batch.kind === "blocked") await ctx.db.patch(row._id, { conversation: { ...turn, state: "cancelled" } });
        return batch;
      }
      const intent = assistantIntent(row.message);
      if (row.status !== "ready" || !intent || !command || args.command.length > 100) return unavailable();
      await requireTenantAuth(ctx, args.orgId, capabilities[intent].permissions);
      const done: Reply = { kind: "done", text: receipts[intent][ar ? 1 : 0] };
      const approve = ["confirm", "اعتمد", "تاكيد"].includes(command);
      // A lost response can leave this review open in the browser. Recover
      // its receipt only for another approval, never for a new instruction.
      if (turn.state === "done") {
        if (approve) return done;
        return { kind:"blocked", text: ar
          ? "انحفظ الطلب الأصلي. ما طبّقت الرسالة الجديدة ولا ألغيت الطلب. راجع السجل قبل أي طلب جديد."
          : "The original request was saved. I didn’t apply the new message or cancel it. Check the register before starting another request." };
      }
      if (turn.state === "cancelled") return unavailable();
      if (cancel) {
        await ctx.db.patch(row._id, {
          conversation: { ...turn, state: "cancelled" },
        });
        return { kind: "cancelled", text: ar ? "ألغيت الطلب." : "Cancelled." };
      }
      const edit = correction(args.command, intent);
      if (!edit && /^(change|edit|عدل|غير)(?: |$)/u.test(command)) {
        await ctx.db.patch(row._id, {
          conversation: { ...turn, state: "cancelled" },
        });
        return {
          kind: "cancelled",
          text: ar
            ? "ما فهمت التعديل. ألغيت الطلب السابق."
            : "I couldn’t identify that edit. I cancelled the previous request.",
        };
      }
      const plan = await prepare(ctx, row);
      if (edit && plan.kind === "blocked" && (intent === "deal" || intent === "quote")) return plan;
      const answer =
        edit ??
        (turn.state === "clarify" && plan.kind === "clarify" && plan.field === turn.snapshot && !approve
          ? { field: plan.field, answer: args.command }
          : undefined);
      if (answer) {
        const fields = parseFields(intent, turn.fields);
        const value = fieldValue(answer.field, answer.answer);
        const revision = (turn.revision ?? 0) + 1;
        if (revision > 16) {
          await ctx.db.patch(row._id, {
            conversation: { ...turn, state: "cancelled" },
          });
          return {
            kind: "cancelled",
            text: ar ? "ابدأ طلب جديد بالتفاصيل الكاملة." : "Start a new request with the complete details.",
          };
        }
        if (!validCorrection(answer.field, value)) {
          if (turn.state === "clarify" && plan.kind === "clarify")
            return { kind: "clarify", proposalId: row._id, text: plan.text };
          await ctx.db.patch(row._id, {
            conversation: { ...turn, state: "cancelled" },
          });
          return {
            kind: "cancelled",
            text: ar
              ? "القيمة مش واضحة. ألغيت الطلب السابق. ابدأ من جديد."
              : "The value was unclear. I cancelled the old request. Start again with the corrected details.",
          };
        }
        // Replacing a whole identity can remove an unrecognized term from
        // dictation. Do not carry money over to the replacement target.
        const previous = fields[answer.field];
        const resetTerms = (intent === "quote" || intent === "deal") &&
          ["customer", "company", "vehicle", "employee", "eligibility"].includes(answer.field) &&
          typeof previous === "string" && words(previous) !== words(String(value)) &&
          [fields.price, fields.deposit, fields.approval, fields.rate, fields.months].some(n => n != null);
        if (resetTerms) {
          delete fields.price;
          delete fields.deposit;
          delete fields.approval;
          delete fields.rate;
          delete fields.months;
        }
        // New id per revision. A delayed confirmation for the old review cannot apply here.
        await ctx.db.patch(row._id, {
          conversation: { ...turn, state: "cancelled" },
        });
        const id = await ctx.db.insert("aiAssistantProposals", {
          orgId: row.orgId,
          requestedBy: row.requestedBy,
          requestedAt: row.requestedAt,
          requestCurrency: row.requestCurrency,
          message: row.message,
          model: row.model,
          status: "ready",
          conversation: { ...turn, revision },
        });
        await ctx.scheduler.runAt(row.requestedAt + reviewWindow, internal.dealerAssistant.clearReview, {
          proposalId: id,
        });
        const next = await privateRow(ctx, await requireOwnedRow(ctx, args.orgId, "aiAssistantProposals", id));
        const result = await present(ctx, next, JSON.stringify({ ...fields, [answer.field]: value }));
        if (resetTerms && result.kind === "clarify") {
          const notice = ar ? "تغيّر الطلب. أدخل المبالغ وشروط التمويل من جديد."
            : "The sale details changed. Enter the amounts and any financing terms again.";
          return { ...result, text: notice + "\n" + result.text };
        }
        return result;
      }
      if (!approve || turn.state !== "review" || plan.kind !== "review" || plan.snapshot !== turn.snapshot)
        return unavailable();
      const result = await plan.execute();
      await ctx.db.patch(row._id, {
        conversation: {
          ...turn,
          state: "done",
          result: typeof result === "string" ? result : undefined,
        },
      });
      return done;
    } catch (e) {
      console.error("Assistant confirmation failed", e instanceof Error ? e.name : "unknown");
      // An uncaught exception rolls the child write and receipt back together.
      return unavailable();
    }
  },
});
