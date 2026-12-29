// @vitest-environment node
import { expect, test } from "vitest";
import { setup } from "../test-utils/dealerAssistantFixture";
import { api } from "./_generated/api";
import { parseFields } from "./domains/ai/dealerFields";

const sales = ["create:sales", "view:sales", "view:customers", "view:vehicles"];

test("unstated payment status gets item-specific feedback, without inventing a payment or a vehicle link", async () => {
  const { t, caller, orgId, net } = await setup({}, ["create:expenses"]);
  const note = "عشر دنانير لسالم بدل شاي وقهوة وعشرين دينار تصليح سيارة الاختبار البريكات الخلفية";
  const input = { orgId, ar: true, message: note };
  const reply = await caller.action(api.dealerAssistant.send, input);
  expect(reply.kind).toBe("blocked");
  for (const word of ["عشر دنانير", "عشرين دينار", "شاي", "تصليح", "الدفع", "لم يُحفظ"]) expect(reply.text).toContain(word);
  const unclear = await caller.action(api.dealerAssistant.send, { ...input, message:note.replace("عشر دنانير", "عصر دانير") });
  expect(unclear.kind).toBe("blocked");
  expect(unclear.text).toContain("المبلغ");
  expect(unclear.text).not.toMatch(/10|١٠|عشر دنانير/u);
  for (const start of ["كلمة غير مفهومة", "أصدر دانيار"]) {
    const request = { ...input, message: start + " بدل شاي وقهوة و 20 دينار تصليح السيارة" };
    const partial = await caller.action(api.dealerAssistant.send, request);
    expect(partial.kind).toBe("blocked");
    expect(partial.text).toMatch(/1\. .*شاي.*\n2\. .*20 دينار.*تصليح/u);
    expect(partial.text).toContain("المبلغ");
    expect(partial.text).not.toMatch(/10|١٠|عشر دنانير/u);
  }
  const digits = await caller.action(api.dealerAssistant.send, {
    ...input, message: "10 دينار بدل شاي وقهوة، و 20 دينار تصليح السيارة.",
  });
  expect(digits.kind).toBe("blocked");
  expect(digits.text).toMatch(/1\. .*10 دينار.*\n2\. .*20 دينار.*\n.*الدفع/u);
  const english = await caller.action(api.dealerAssistant.send, {
    orgId, ar:false, message:"Ten dinars for coffee and twenty dinars for car repairs.",
  });
  expect(english.text).toMatch(/ten dinars.*coffee/is);
  expect(english.text).toMatch(/twenty dinars.*repair/is);
  expect(english.text).toContain("No items saved");
  const secondEmployee = await setup({}, ["view:tasks"]);
  const denied = await secondEmployee.caller.action(api.dealerAssistant.send, { ...input, orgId: secondEmployee.orgId });
  expect(denied.kind).toBe("blocked");
  expect(denied.text).not.toContain("شاي");
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("expenses").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("a new financed deal with dictated pauses asks for the missing vehicle without treating the deposit as price", async () => {
  const { t, caller, orgId, net, d } = await setup({}, sales);
  await t.run(ctx => ctx.db.patch(d.customerId, {firstName:"أحمد",lastName:"محمد"}));
  const message = "صفقة جديدة للعميل اسمه أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج تجربة.";
  const args = { orgId, ar: true, message, requestId: crypto.randomUUID() };
  const result = await caller.action(api.dealerAssistant.send, args);
  expect(result.kind).toBe("clarify");
  if (result.kind !== "clarify") throw new Error("Missing question");
  expect(result.text).toContain("سيارة");
  const proposal = await t.run(ctx => ctx.db.get(result.proposalId));
  const fields = parseFields("deal", proposal?.conversation?.fields ?? "{}");
  expect(fields).toMatchObject({ mode:"FINANCED", deposit:2000 });
  expect(fields.price).toBeUndefined();
  expect(await caller.action(api.dealerAssistant.send, args)).toEqual(result);
  const cancelled = await caller.mutation(api.dealerAssistant.confirm, {orgId, proposalId:result.proposalId, command:"إلغاء"});
  expect(cancelled.kind).toBe("cancelled");
  expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("a payment amount between a lender and a vehicle stays a proposed deposit, never a price or a receipt", async () => {
  const { t, caller, orgId, net } = await setup({}, sales);
  const prefix = "صفقة جديدة للعميل اسمه أحمد محمد الصفقة على شركة الاختبار لتمويل ";
  for (const [field, deposit] of [
    ["دفعه لالفين دينار", 2000],
    ["دفعة لـ١٥٠٠ دينار", 1500],
    ["دفعة لألفين ونصف دينار", undefined],
    ["دفعة لاسم العميل", undefined],
    ["دفعة لألفين دولار", undefined],
  ] as const) {
    const message = prefix + field + " السيارة نموذج تجربة";
    const reply = await caller.action(api.dealerAssistant.send, { orgId, ar: true, message });
    if (reply.kind === "blocked" && deposit === undefined) continue;
    if (reply.kind !== "clarify") throw new Error("Expected a clarification");
    const row = await t.run(ctx => ctx.db.get(reply.proposalId));
    const fields = parseFields("deal", row?.conversation?.fields ?? "{}");
    expect(fields.mode).toBe("FINANCED");
    expect(fields.price).toBeUndefined();
    expect(fields.deposit).toBe(deposit);
    expect((await caller.mutation(api.dealerAssistant.confirm, {
      orgId, proposalId: reply.proposalId, command: "إلغاء",
    })).kind).toBe("cancelled");
  }
  expect(await t.run(ctx => ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("garbled loan terms and mixed instructions never result in another operation or a paid model call", async () => {
  const { t, caller, orgId, net } = await setup({}, [...sales,"create:expenses"]);
  const garbled = "سفقة جديدة للعميل اسمه أحمد محمد السفقة على شركة الاختبار التمويل ودفعول الفين دينار السيارة نموذج تجربة";
  const reply = await caller.action(api.dealerAssistant.send, {orgId, ar:true, message:garbled});
  expect(reply.kind).toBe("blocked");
  expect(reply.text).toContain("صفقة");
  expect(reply.text).toContain("الدفعة الأولى");
  for (const message of [
    "صفقة جديدة للعميل أحمد محمد، دفعة أولى ٢٠٠٠ دينار، دفعت ١٠ بنزين كاش",
    "صفقة جديدة للعميل اسمه أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج تجربة، مصروف معلق ٣ بنزين",
    "صفقة جديدة للعميل أحمد محمد، اكتب قصيدة",
    "Ten dinars for coffee and twenty dinars for car repairs then explain politics",
  ]) expect((await caller.action(api.dealerAssistant.send, {orgId, ar:true, message})).kind).toBe("blocked");
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("dictated fields confer no deal privileges", async () => {
  const { t, caller, orgId, net } = await setup({}, ["create:expenses"]);
  const message = "صفقة جديدة للعميل اسمه أحمد محمد، الصفقة على شركة الاختبار للتمويل، دفعة أولى ألفين دينار، السيارة نموذج تجربة.";
  const submit = caller.action(api.dealerAssistant.send, { orgId, ar:true, message });
  await expect(submit).resolves.toMatchObject({kind:"blocked",text:expect.stringContaining("صلاحياتك")});
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});
