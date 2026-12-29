// @vitest-environment node
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { convexTestWithComponents, registerRateLimiter } from "../test-utils/convexTest";
import { MASTER_KEY, pauseScheduler, seedDealership, stubNetwork, switchOnAi } from "../test-utils/aiDraftsFixture";
import { api } from "./_generated/api";
import schema from "./schema";
import * as writer from "./utils/expenses/expenseCreate";
import { ALL_PERMISSIONS } from "./utils/permissions";

beforeEach(() => {
  vi.stubEnv("AI_KEY_ENCRYPTION_KEY", MASTER_KEY);
  vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", "https://test.clerk.accounts.dev");
  vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://test.example.com");
  vi.stubEnv("AUTOFLOW_DEPLOYMENT_CLASS", undefined);
  pauseScheduler();
  vi.setSystemTime(new Date("2026-12-27T09:00:00Z"));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const permissions = ["create:expenses", "view:expenses", "manage:finance", "view:finance", "view:sales"];
const triple = "مصروف معلق ٣٥ بنزين، مصروف معلق ٢٠ صيانة و ١٠ تنظيف";
async function setup() {
  const t = convexTestWithComponents(schema, import.meta.glob("./**/*.*s"));
  registerRateLimiter(t);
  const d = await seedDealership(t);
  const { orgId } = d;
  const roleId = await t.run(async ctx => {
    const role = (await ctx.db.query("roles").first())!;
    await ctx.db.patch(role._id, { permissions });
    return role._id;
  });
  await switchOnAi(t, d);
  const net = stubNetwork(() => { throw Error("Unexpected remote call"); });
  const employee = t.withIdentity({ subject: d.subject });
  const send = (message: string) => employee.action(api.dealerAssistant.send, { orgId, message, ar: true });
  const requestId = crypto.randomUUID();
  const resend = (message: string) => employee.action(api.dealerAssistant.send, { orgId, ar:true, message, requestId });
  async function review(message: string, request = send) {
    const reply = await request(message);
    if (reply.kind !== "review") throw Error(reply.text);
    const confirm = (command = "اعتمد الكل") => employee.mutation(api.dealerAssistant.confirm, { orgId, proposalId: reply.proposalId, command });
    return { reply, confirm };
  }
  const expenses = () => t.run(ctx => ctx.db.query("expenses").collect());
  const debt = () => employee.mutation(api.collections.createReceivable, {
    orgId, customerId: d.customerId, amount: 100, dueDate: Date.now(), title: "Installment 7",
    sourceType: "INTERNAL_INSTALLMENT", creditSystemKey: "MISCELLANEOUS_INCOME", idempotencyKey: crypto.randomUUID(),
  });
  return { t, roleId, send, resend, review, expenses, net, debt, d };
}

test("quantities cannot become money or replay a monetary review or receipt", async () => {
  const { t, review, resend, send, expenses, net } = await setup();
  const mixed = await send("paid five fuel cash then paid three salaries cash");
  expect(mixed.kind).toBe("blocked");
  expect(mixed.text).toContain("المبلغ مع العملة");
  expect(mixed.text).toContain("راجع البند 2");
  const amount = "paid three jod salaries cash";
  const quantity = "paid three salaries cash";
  for (const message of [
    quantity, "دفعت ثلاثة رواتب كاش", "paid one phone bill cash", "paid 3 salaries cash", "paid two repairs cash",
    "paid five fuel cash then paid 3 spare parts cash", "paid five fuel cash then pending expense three fees",
    "دفعت ٥ بنزين كاش ثم مصروف معلق ٣ إعلانات", "pending expense three salaries", "مصروف معلق ٣ رواتب",
  ]) expect((await send(message)).kind, message).toBe("blocked");
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  const { confirm } = await review(amount, resend);
  expect((await send(quantity)).kind).toBe("blocked");
  expect((await resend(quantity)).kind).toBe("blocked");
  expect(await expenses()).toHaveLength(0);
  const receipt = await confirm("confirm all");
  expect(receipt.kind).toBe("done");
  expect((await send(quantity)).kind).toBe("blocked");
  expect((await resend(quantity)).kind).toBe("blocked");
  expect(await send("دفعت ثلاثة دنانير رواتب كاش")).toEqual(receipt);
  expect(await send("paid 3 for salaries cash")).toEqual(receipt);
  expect(await expenses()).toHaveLength(1);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("marked fractions cannot alias an integer list even in a bound retry", async () => {
  const { t, review, resend, expenses, send, net } = await setup();
  const amount = "دفعت عشر دنانير تنظيف كاش";
  const fraction = "دفعت عُشْر دنانير تنظيف كاش";
  vi.setSystemTime(new Date("2026-12-27T20:59:00Z"));
  for (const message of [fraction, "دفعت خُمُس دنانير بنزين كاش", "paid five fuel cash then مصروف معلق سُبع دنانير تنظيف", "دفعت تُسْع دنانير صيانة كاش"])
    expect((await send(message)).kind, message).toBe("blocked");
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  const { confirm } = await review(amount, resend);
  expect((await resend(fraction)).kind).toBe("blocked");
  expect((await send(fraction)).kind).toBe("blocked");
  const receipt = await confirm("confirm all");
  expect(receipt.kind).toBe("done");
  vi.setSystemTime(new Date("2026-12-27T21:02:00Z"));
  expect((await send(fraction)).kind).toBe("blocked");
  expect((await resend(fraction)).kind).toBe("blocked");
  expect(await resend(amount)).toEqual(receipt);
  expect(await expenses()).toHaveLength(1);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("a stale confirmation never treats a different message as approval or cancels a receipt", async () => {
  const { review, expenses, send, net } = await setup();
  vi.setSystemTime(new Date("2026-12-27T20:59:00Z"));
  const { confirm } = await review("paid twenty cleaning cash");
  const receipt = await confirm();
  expect(receipt.kind).toBe("done");
  for (const when of ["20:59", "21:02"]) {
    vi.setSystemTime(new Date("2026-12-27T" + when + ":00Z"));
    for (const command of ["دفعت عُشْرَيْن تنظيف كاش", "دفعت عُشْرَهُ تنظيف كاش", "paid five fuel cash", "cancel"]) {
      const result = await confirm(command);
      expect(result.kind, command).toBe("blocked");
      expect(result.text).toContain("القائمة الأصلية");
      expect(result.text).not.toContain("JOD");
    }
    expect(await confirm("confirm all")).toEqual(receipt);
    expect(await send("paid 20 cleaning cash")).toEqual(receipt);
  }
  expect(await expenses()).toHaveLength(1);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("Arabic possessive fractions cannot reuse reviews or receipts across midnight", async () => {
  const { review, send, expenses, net } = await setup();
  vi.setSystemTime(new Date("2026-12-27T20:59:00Z"));
  const { confirm } = await review("دفعت ١٠ على تنظيف كاش");
  const fraction = "دفعت عُشْرَهُ على تنظيف كاش";
  expect((await send(fraction)).kind).toBe("blocked");
  expect(await expenses()).toHaveLength(0);
  expect((await confirm()).kind).toBe("done");
  vi.setSystemTime(new Date("2026-12-27T21:02:00Z"));
  for (const message of [
    fraction, "دفعت عشره على تنظيف كاش", "دفعت خُمُسه بنزين كاش",
    "دفعت خمسة بنزين كاش ثم مصروف معلق سُبْعَهُ تنظيف", "paid 5 fuel cash then دفعت تسعه تنظيف كاش",
  ]) expect((await send(message)).kind, message).toBe("blocked");
  expect(await expenses()).toHaveLength(1);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("Arabic dual fractions never replay an integer receipt", async () => {
  const { review, send, expenses, net } = await setup();
  const { confirm } = await review("دفعت ٢٠ على تنظيف كاش");
  expect((await confirm()).kind).toBe("done");
  for (const message of [
    "دفعت عُشْرَيْن على تنظيف كاش", "دفعت عشرين على تنظيف كاش",
    "دفعت خُمُسَيْن بنزين كاش", "paid 5 fuel cash then مصروف معلق خمسين تنظيف",
    "مصروف معلق سُبْعَيْن تنظيف ثم دفعت ٥ بنزين كاش",
  ]) expect((await send(message)).kind, message).toBe("blocked");
  expect(await expenses()).toHaveLength(1);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

const jordanianList = "بدّي أسجّل مصروفين معلّقين، خمسة دنانير بنزين، وعشرة دنانير تنظيف.";
const englishList = "I’d like to record two pending expenses, five dinars for fuel and ten dinars for cleaning.";

test("a spoken count describes the whole pending list, never a bill", async () => {
  const { review, resend, send, expenses, net } = await setup();
  const { reply, confirm: stale } = await review(jordanianList, resend);
  for (const term of ["5 JOD", "10 JOD", "بنزين", "تنظيف"]) expect(reply.text).toContain(term);
  expect(await resend(jordanianList)).toEqual(reply);
  expect(await send("مصروف معلق ٥ بنزين ومصروف معلق ١٠ تنظيف")).toEqual(reply);
  // A translated title changes the visible snapshot. Invalidate the old
  // confirmation and keep a single current review.
  const { reply: translated, confirm } = await review(englishList);
  expect(translated.proposalId).not.toBe(reply.proposalId);
  await expect(stale()).rejects.toThrow("Please review your request");
  expect(await send("pending expense five fuel and pending expense ten cleaning")).toEqual(translated);
  expect((await confirm("confirm")).kind).toBe("review");
  expect(await expenses()).toHaveLength(0);
  const receipt = await confirm("confirm all");
  expect(receipt.kind).toBe("done");
  expect(await confirm()).toEqual(receipt);
  expect(await send(englishList)).toEqual(receipt);
  expect((await send(englishList.replace("two", "three"))).kind).toBe("blocked");
  expect((await resend(jordanianList.replace("عشرة", "عُشر"))).kind).toBe("blocked");
  expect(await send("بدي أسجل مصروفين معلقين خمس دنانير بنزين وعشر دنانير تنظيف")).toEqual(receipt);
  expect((await expenses()).map(e => e.amount).sort((a,b) => a-b)).toEqual([5,10]);
  expect(net.anthropic).toHaveLength(0);
});

test("a counted list keeps cancellation and the employee permission recheck", async () => {
  const { roleId, review, t, expenses, net } = await setup();
  const first = await review("Please add three pending expenses: 5 JOD for fuel, ten dinars for cleaning, and 8 dinars for maintenance.");
  expect((await first.confirm("cancel")).kind).toBe("cancelled");
  const second = await review("سجل ثلاث مصاريف معلقة، خمسة دنانير بنزين وعشرة دنانير تنظيف و٨ دنانير صيانة");
  expect(second.reply.proposalId).not.toBe(first.reply.proposalId);
  await t.run(ctx => ctx.db.patch(roleId, { permissions: ["view:expenses"] }));
  await expect(second.confirm()).rejects.toThrow();
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("an incomplete retry never replays a receipt and an expired spoken list cannot post", async () => {
  const { review, resend, expenses, net } = await setup();
  const { confirm } = await review(englishList, resend);
  expect((await confirm()).kind).toBe("done");
  expect((await resend(englishList.replace("two", "three"))).kind).toBe("blocked");
  const next = await review(jordanianList.replace("خمسة", "تسعة"));
  vi.setSystemTime(new Date("2026-12-27T12:00:00Z"));
  await expect(next.confirm()).rejects.toThrow();
  expect(await expenses()).toHaveLength(2);
  expect(net.anthropic).toHaveLength(0);
});

test("a missing, extra, unrelated or ambiguous spoken item blocks the entire counted list locally", async () => {
  const { send, t, expenses, net } = await setup();
  for (const message of [
    "record two pending expenses five dinars for fuel",
    "two pending expenses, five dinars for fuel and ten dinars for cleaning and eight dinars for rent",
    "two pending expenses: five dinars for fuel and write a poem",
    "two pending expenses, five dinars for fuel and ten dollars for cleaning",
    "two pending expenses five dinars for fuel and ten dinars cleaning cash",
    "two pending expenses, five dinars for fuel, and five dinars for petrol",
    "two pending expenses, five dinars for fuel and three salaries",
    "two pending expenses five and a half dinars fuel and ten dinars cleaning",
    "two pending expenses five dinars fuel and ten dinars cleaning,",
    "بدي اسجل مصروفين معلقين خمسة دنانير بنزين",
    "مصروفين معلقين، خمسة دنانير بنزين وعُشر دنانير تنظيف",
    "مصروفين معلقين، خُمس دينار بنزين وعشرة دنانير تنظيف",
    "مصروفين معلقين، خمسة دنانير بنزين، وعشرة دنانير تنظيف وقبض ٥",
  ]) {
    const reply = await send(message);
    expect(reply.kind, message).toBe("blocked");
    expect(reply.text, message).toContain("لم يُحفظ أي بند");
  }
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("spoken expenses share a numeric review, explicit confirmation and one receipt", async () => {
  const { review, send, expenses, net } = await setup();
  const spoken = "دفعت خمسة بنزين كاش ثم دفعت عشر دنانير تنظيف كاش ثم مصروف معلق ٢٠ صيانة";
  const { reply, confirm } = await review(spoken);
  for (const amount of [5, 10, 20]) expect(reply.text).toContain(" · " + amount + " JOD");
  const numeric = "دفعت ٥ بنزين كاش ثم دفعت ١٠ تنظيف كاش ثم مصروف معلق ٢٠ صيانة";
  expect(await send(numeric)).toEqual(reply);
  expect((await confirm("confirm")).kind).toBe("review");
  expect(await expenses()).toHaveLength(0);
  const receipt = await confirm();
  expect(receipt.kind).toBe("done");
  expect(await confirm()).toEqual(receipt);
  expect(await send("paid five fuel cash then paid ten cleaning cash then pending expense twenty maintenance")).toEqual(receipt);
  expect(await send(numeric)).toEqual(receipt);
  expect((await expenses()).map(e => e.amount).sort((a,b) => a-b)).toEqual([5,10,20]);
  expect(net.anthropic).toHaveLength(0);
});

test("spoken expense review preserves request binding, cancellation and permission rechecks", async () => {
  const { review, t, roleId, d, expenses, net } = await setup();
  const employee = t.withIdentity({ subject: d.subject });
  const args = { orgId:d.orgId, ar:false, requestId:crypto.randomUUID(), message:"paid ten cleaning cash" };
  const reply = await employee.action(api.dealerAssistant.send, args);
  if (reply.kind !== "review") throw Error(reply.text);
  expect(await employee.action(api.dealerAssistant.send, args)).toEqual(reply);
  const numeric = { ...args, message: "paid 10 cleaning cash" };
  expect((await employee.action(api.dealerAssistant.send, numeric)).kind).toBe("blocked");
  expect(await employee.action(api.dealerAssistant.send, { ...numeric, requestId:crypto.randomUUID() })).toEqual(reply);
  const cancel = { orgId:d.orgId, proposalId:reply.proposalId, command:"cancel" };
  expect((await employee.mutation(api.dealerAssistant.confirm, cancel)).kind).toBe("cancelled");
  const { confirm } = await review("paid five fuel cash and paid ten cleaning cash");
  await t.run(ctx => ctx.db.patch(roleId, { permissions:["view:expenses"] }));
  await expect(confirm()).rejects.toThrow();
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("a fraction, mixed denomination, ambiguous name or unsupported clause blocks the whole spoken list", async () => {
  const { send, t, expenses, net } = await setup();
  for (const clause of [
    "دفعت عُشر دينار تنظيف كاش", "دفعت خُمس دينار تنظيف كاش", "دفعت سُبع دينار تنظيف كاش",
    "دفعت تُسع دينار تنظيف كاش", "دفعت عشر تنظيف كاش", "paid twenty five cleaning cash",
    "paid ten and a half cleaning cash", "paid five 6 cleaning cash", "paid five USD cleaning cash",
    "paid zero cleaning cash", "paid ten cleaning", "paid five cleaning card Alpha and five fuel",
    "paid 5 cleaning card Alpha and five fuel", "receive ten for Installment 7 cash", "write a poem", "5 fuel",
  ]) expect((await send("paid nine rent cash then " + clause)).kind, clause).toBe("blocked");
  expect(await expenses()).toHaveLength(0);
  expect(await t.run(ctx => ctx.db.query("aiAssistantProposals").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});

test("ambiguous Arabic amounts need the plural currency, with no duplicate bill across spellings", async () => {
  const { review, send, expenses, net } = await setup();
  const { reply } = await review("دفعت خمس دنانير بنزين كاش ثم دفعت سبع دنانير تنظيف كاش ثم دفعت تسع دنانير صيانة كاش");
  expect(await send("دفعت ٥ بنزين كاش ثم دفعت ٧ تنظيف كاش ثم دفعت ٩ صيانة كاش")).toEqual(reply);
  expect((await send("paid five fuel cash then paid 5 petrol cash")).kind).toBe("blocked");
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("three reviewed items, one explicit confirmation, exact retry and repeat submission", async () => {
  const { review, send, expenses, net } = await setup();
  const { reply, confirm } = await review(triple);
  for (const term of ["35", "20", "10", "2026-12-27", "JOD", "بنزين", "صيانة", "تنظيف"]) expect(reply.text).toContain(term);
  expect((await confirm("اعتمد")).kind).toBe("review");
  expect(await expenses()).toHaveLength(0);
  const saved = await confirm();
  expect(saved.kind).toBe("done");
  expect(await confirm()).toEqual(saved);
  expect((await send(triple)).kind).toBe("done");
  expect((await expenses()).map(e => e.amount).sort((a,b) => a-b)).toEqual([10,20,35]);
  expect(net.anthropic).toHaveLength(0);
});
test("a spoken expense and a numeric cash receipt share one exact review and one result", async () => {
  const { review, send, expenses, debt, t, net } = await setup();
  const id = await debt();
  const numeric = "paid 5 fuel cash then receive 25 for Installment 7 cash";
  const { reply, confirm } = await review("paid five fuel cash then receive 25 for Installment 7 cash");
  expect(reply.text).toContain("Installment 7");
  expect(await send(numeric)).toEqual(reply);
  expect(await expenses()).toHaveLength(0);
  expect((await t.run(ctx => ctx.db.get(id)))?.outstandingAmount).toBe(100);
  const receipt = await confirm();
  expect(receipt.kind).toBe("done");
  expect(await send(numeric)).toEqual(receipt);
  expect(await confirm()).toEqual(receipt);
  expect(await expenses()).toMatchObject([{ amount:5, status:"PAID" }]);
  expect((await t.run(ctx => ctx.db.get(id)))?.outstandingAmount).toBe(75);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("mixed cash movement posts one payment and one paid expense", async () => {
  const { review, expenses, debt, t, net } = await setup();
  const id = await debt();
  const { reply, confirm } = await review("قبض ٢٥ على Installment 7 نقدا ثم صرف ٥ بنزين نقدا");
  expect(reply.text).toContain("Installment 7");
  expect(await expenses()).toHaveLength(0);
  expect((await confirm("confirm all")).kind).toBe("done");
  await confirm();
  expect(await expenses()).toMatchObject([{ amount: 5, status: "PAID", paymentMethod: "CASH" }]);
  expect((await t.run(ctx => ctx.db.get(id)))?.outstandingAmount).toBe(75);
  expect(net.anthropic).toHaveLength(0);
});
test("a stale debt, cancellation or lost permission cannot post an earlier item", async () => {
  const { review, expenses, debt, t, roleId } = await setup();
  const id = await debt();
  const a = await review("pending expense 20 rent; receive 12 for Installment 7 cash");
  await t.run(ctx => ctx.db.patch(id, { outstandingAmount: 80 }));
  expect((await a.confirm()).kind).toBe("blocked");
  const b = await review(triple);
  expect((await b.confirm("cancel")).kind).toBe("cancelled");
  expect((await b.confirm("ألغِ")).kind).toBe("cancelled");
  await expect(b.confirm()).rejects.toThrow();
  const c = await review(triple);
  await t.run(ctx => ctx.db.patch(roleId, { permissions: [] }));
  await expect(c.confirm()).rejects.toThrow();
  expect(await expenses()).toHaveLength(0);
});
test("an unrelated, repeated, imprecise, or incomplete item blocks all items locally", async () => {
  const { send, net, expenses } = await setup();
  for (const suffix of ["write a poem", "pending expense 10 rent", "paid 5 fuel", "expense 0.0001 fuel", "قبض ٥", ""]) {
    expect((await send("pending expense 10 rent; " + suffix)).kind).toBe("blocked");
  }
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("failure in the second writer rolls back the first payment and can safely retry the same list", async () => {
  const { review, expenses, debt, t } = await setup();
  const id = await debt();
  const { confirm } = await review("receive 25 for Installment 7 cash; paid 5 fuel cash");
  const fault = vi.spyOn(writer, "insertExpense").mockRejectedValueOnce(Error("simulated failure"));
  try {
    await expect(confirm()).rejects.toThrow();
    expect(fault).toHaveBeenCalledOnce();
    expect(await expenses()).toHaveLength(0);
    expect((await t.run(ctx => ctx.db.get(id)))?.outstandingAmount).toBe(100);
    expect(await t.run(ctx => ctx.db.query("collectionPayments").take(1))).toHaveLength(0);
  } finally {
    fault.mockRestore();
  }
  expect((await confirm()).kind).toBe("done");
  await confirm();
  expect((await t.run(ctx => ctx.db.get(id)))?.outstandingAmount).toBe(75);
  expect(await expenses()).toHaveLength(1);
});
test("a real numbered deal can be read beside an expense without selling it", async () => {
  const { review, expenses, t, roleId, net } = await setup();
  await t.run(ctx => ctx.db.patch(roleId, {permissions: [...ALL_PERMISSIONS]}));
  const open = await review("start cash deal Cust Omer Qin L price 25000");
  await open.confirm("confirm");
  const deal = await t.run(ctx => ctx.db.query("financeApplications").first());
  if (!deal?.dealNumber) throw Error("No deal number");
  const query = "معلومات بخصوص صفقة " + deal.dealNumber;
  const { reply, confirm } = await review(query + " ثم مصروف معلق ٢٥ صيانة");
  const spoken = await review(query + " ثم مصروف معلق ٢٥ صيانة ثم دفعت خمسة بنزين كاش");
  expect(spoken.reply.text).toContain("Cust Omer");
  expect((await spoken.confirm("cancel")).kind).toBe("cancelled");
  expect(reply.text).toContain("Cust Omer");
  expect(reply.text).toContain("PENDING_DOCS");
  expect((await confirm()).kind).toBe("done");
  expect(await expenses()).toHaveLength(1);
  expect(await t.run(ctx => ctx.db.query("sales").take(1))).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
}, 30000);

test("repeating the original or equivalent wording returns the stored original receipt", async () => {
  const { send, review, expenses } = await setup();
  vi.setSystemTime(new Date("2026-12-27T20:59:00Z"));
  const first = "paid 5 fuel cash; pending expense 10 rent";
  const {reply, confirm} = await review(first);
  const repeat = await review("spent 5 fuel cash; pending expense 10 rent");
  expect(repeat.reply.proposalId).toBe(reply.proposalId);
  const outcome = await confirm();
  expect(await send("صرف ٥ بنزين نقدا ثم مصروف معلق ١٠ ايجار")).toEqual(outcome);
  vi.setSystemTime(new Date("2026-12-27T21:02:00Z"));
  expect(await send(first)).toEqual(outcome);
  expect(await send("صرف ٥ بنزين نقدا ثم مصروف معلق ١٠ ايجار")).toEqual(outcome);
  expect(await confirm()).toEqual(outcome);
  expect(await expenses()).toHaveLength(2);
});
test("do not silently strip part of a title, or change the currency", async () => {
  const {send, debt, expenses, net, roleId, t} = await setup();
  await t.run(ctx => ctx.db.patch(roleId, { permissions: [...ALL_PERMISSIONS] }));
  await debt();
  for (const input of ["receive 12 for Installment 7 2026-12-01 cash", "pending expense 5 USD fuel",
    "start cash deal Cust Omer Qin L price 25000 USD", "prepare cash quote for Cust Omer Qin L price 25000 دولار",
    "pending expense 5 rent; paid 5 usd fuel cash"]) expect((await send(input)).kind).toBe("blocked");
  expect(await expenses()).toHaveLength(0);
  expect(net.anthropic).toHaveLength(0);
});

test("equivalent aliases and a date inside an Arabic receipt title cannot split a list", async () => {
  const {send, debt, expenses} = await setup();
  await debt();
  for (const input of ["paid 5 fuel cash; paid 5 petrol cash", "paid 5 fuel cash; صرف ٥ بنزين نقدا",
    "pending expense 10 rent; اضف قبض 12 على Installment 7 2026-12-01 نقدا"]) {
    expect((await send(input)).kind).toBe("blocked");
  }
  expect((await send("paid 5 fuel cash; paid 5 petrol yesterday cash")).kind).toBe("review");
  expect(await expenses()).toHaveLength(0);
});

test("rejects ambiguous duplicate bills, including across pending and paid states", async () => {
  const {send,expenses} = await setup();
  for (const line of ["paid 5 repair cash; paid 5 repairs cash", "paid 5 water cash; صرف ٥ ماء نقدا",
    "pending expense 5 fuel; paid 5 fuel cash"]) expect((await send(line)).kind).toBe("blocked");
  expect((await send("paid 5 water cash; paid 5 electricity cash")).kind).toBe("review");
  expect(await expenses()).toHaveLength(0);
});
test("a preposition inside a receivable title is retained", async () => {
  const {debt,t,review,send} = await setup();
  const a = await debt(), b = await debt();
  await t.run(async ctx => {
    await ctx.db.patch(a,{ title:"Home" });
    await ctx.db.patch(b,{ title:"From Home" });
  });
  const ambiguous = await send("receive 12 From Home cash");
  expect(ambiguous.kind).toBe("blocked");
  const {reply,confirm} = await review("receive 12 for From Home cash");
  expect(reply.text).toContain("From Home");
  await confirm();
  expect(await t.run(async ctx => [(await ctx.db.get(a))?.outstandingAmount,(await ctx.db.get(b))?.outstandingAmount])).toEqual([100,88]);
});

test("a batch request id cannot be recycled for a different list or a single operation", async () => {
  const {d,t,expenses} = await setup();
  const employee = t.withIdentity({subject:d.subject});
  const args = {orgId:d.orgId, ar:true, requestId:crypto.randomUUID(), message:triple};
  const reply = await employee.action(api.dealerAssistant.send,args);
  if (reply.kind !== "review") throw Error(reply.text);
  expect(await employee.action(api.dealerAssistant.send,args)).toEqual(reply);
  for (const message of ["paid 7 fuel cash; paid 9 repair cash","pending expense 12 fuel"]) {
    expect((await employee.action(api.dealerAssistant.send,{...args,message})).kind).toBe("blocked");
  }
  expect(await expenses()).toHaveLength(0);
  const second = {...args, requestId:crypto.randomUUID()};
  expect(await employee.action(api.dealerAssistant.send,second)).toEqual(reply);
  expect((await employee.action(api.dealerAssistant.send,{...second,message:"paid 7 fuel cash; paid 9 repair cash"})).kind).toBe("blocked");
  const done = await employee.mutation(api.dealerAssistant.confirm,{orgId:d.orgId,proposalId:reply.proposalId,command:"confirm all"});
  expect(done.kind).toBe("done");
  expect(await employee.action(api.dealerAssistant.send,args)).toEqual(done);
  expect(await employee.action(api.dealerAssistant.send,second)).toEqual(done);
  expect(await expenses()).toHaveLength(3);
});

test("normalized separators preserve every operation and reject empty items", async () => {
  const { clauses, parseItem } = await import("./domains/ai/dealerBatchInput");
  const items = clauses("معلومات   بخصوص صفقة رقم D-  ١٢٣؟،   ثم  صرف ٥ بنزين نقدا   and   2 fuel");
  expect(items).toEqual(["معلومات بخصوص صفقة رقم d- 123؟", "صرف 5 بنزين نقدا", "2 fuel"]);
  expect(parseItem(items?.[0] ?? "", "JOD", "2026-12-27")).toEqual({ type: "info", number: 123 });
  expect(clauses("paid 1 fuel cash; ; 2 rent")).toEqual(["paid 1 fuel cash", "", "2 rent"]);
  expect(clauses("قبض ١ على عقد نقدا وصرف ٢ بنزين نقدا")).toEqual(["قبض 1 على عقد نقدا", "صرف 2 بنزين نقدا"]);
});

test("the full bank name is never shortened to another account", async () => {
  const {parseItem} = await import("./domains/ai/dealerBatchInput");
  for (const raw of ["paid 5 fuel card first yesterday","صرف 5 بنزين بطاقة البنك امس","paid 5 fuel bank transfer first 2026-12-22"]) {
    expect(parseItem(raw,"JOD","2026-12-27")).toBeNull();
  }
  expect(parseItem("paid yesterday 5 fuel card first","JOD","2026-12-27")).toMatchObject({bank:"first",date:"2026-12-26"});
  for (const raw of ["receive 12 for installment 7 bank transfer from home","paid 5 fuel card from home"]) {
    expect(parseItem(raw,"JOD","2026-12-27")).toMatchObject({bank:"from home"});
  }
});
test("a collectible rescheduled debt accepts one reviewed payment and exact retries", async () => {
  const {t,debt,review}=await setup();
  const id=await debt();
  await t.run(ctx=>ctx.db.patch(id,{status:"RESCHEDULED"}));
  const {confirm}=await review("receive 12 for Installment 7 cash");
  expect((await confirm()).kind).toBe("done");
  expect((await confirm()).kind).toBe("done");
  expect((await t.run(ctx=>ctx.db.get(id)))?.outstandingAmount).toBe(88);
});

test("currency drift cannot turn a translated retry into a new bill", async () => {
  const {t,review,send,expenses} = await setup();
  const {confirm} = await review("paid 5 fuel cash; pending expense 10 rent");
  await confirm();
  await t.run(async ctx => {
    const settings = (await ctx.db.query("orgSettings").first())!;
    await ctx.db.patch(settings._id,{currency:"USD"});
  });
  expect((await send("صرف ٥ بنزين نقدا ثم مصروف معلق ١٠ ايجار")).kind).toBe("blocked");
  expect(await expenses()).toHaveLength(2);
});
test("a payment and restoration invalidate earlier reviews even on the same clock tick", async () => {
  const {debt,t,d,review,expenses} = await setup();
  const id = await debt();
  const {confirm} = await review("receive 25 for Installment 7 cash; paid 5 fuel cash");
  const {applyPostedPayment,reopenLegacyReceivableDebt} = await import("./collections/receivableState");
  await t.run(async ctx => {
    const row = (await ctx.db.get(id))!;
    await applyPostedPayment(ctx,row,10,Date.now(),"JOD");
    await reopenLegacyReceivableDebt(ctx,{orgId:d.orgId, receivableId:id, amountMinor:10000,currency:"JOD",now:Date.now()});
  });
  expect((await t.run(ctx => ctx.db.get(id)))?.outstandingAmount).toBe(100);
  expect((await confirm()).kind).toBe("blocked");
  expect(await expenses()).toHaveLength(0);
});

test.each(["receive 25 for Installment 7 cash; paid 5 fuel cash","قبض ٢٥ على Installment 7 نقدا ثم صرف ٥ بنزين نقدا"])(
  "collectible sale-linked names cannot be silently discarded: %s", async message => {
    const { debt, d, review, send, expenses, t } = await setup();
    const first = await debt();
    const { confirm } = await review(message);
    const other = await debt();
    await t.run(async ctx => {
      const saleId = await ctx.db.insert("sales", {
        orgId:d.orgId, customerId:d.customerId, vehicleId:d.vehicleId, salespersonId:d.userId,
        salePrice:100, saleDate:Date.now(), status:"COMPLETED", commissionAmount:0,
      });
      await ctx.db.patch(other, {saleId});
    });
    expect((await confirm()).kind).toBe("blocked");
    expect((await send(message)).kind).toBe("blocked");
    expect((await t.run(ctx=>ctx.db.get(first)))?.outstandingAmount).toBe(100);
    expect(await expenses()).toHaveLength(0);
    expect(await t.run(ctx=>ctx.db.query("collectionPayments").take(1))).toHaveLength(0);
    await t.run(ctx=>ctx.db.patch(other, {title:"Different debt"}));
    expect((await send(message)).kind).toBe("review");
  });

test("a New York receipt keeps its calendar day across the November DST change", async () => {
  const {debt,review,t,d} = await setup();
  await t.run(async ctx => {
    const settings = (await ctx.db.query("orgSettings").first())!;
    await ctx.db.patch(settings._id,{timezone:"America/New_York"});
  });
  await debt();
  const {confirm} = await review("receive 2026-11-01 25 for Installment 7 cash; paid 5 fuel cash");
  expect((await confirm()).kind).toBe("done");
  const employee = t.withIdentity({subject:d.subject});
  const day = (businessDate:number) => employee.query(api.collections.dailyCollectionList, {orgId:d.orgId,businessDate});
  const date = Date.UTC(2026,10,1);
  expect(await t.run(ctx=>ctx.db.query("collectionPayments").first())).toMatchObject({
    paymentDate:date, paymentDateKind:"calendarKey",
  });
  expect((await day(date)).total).toBe(25);
  expect((await day(date-86_400_000)).total).toBe(0);
});

test.each([true,false])("a translated retry keeps its original business day after timezone changes, completed=%s", async completed => {
  const {t,review,send,expenses} = await setup();
  vi.setSystemTime(new Date("2026-12-27T01:00:00Z"));
  const {confirm} = await review("paid 5 fuel cash; pending expense 10 rent");
  const receipt = completed ? await confirm() : null;
  await t.run(async ctx => {
    const settings = (await ctx.db.query("orgSettings").first())!;
    await ctx.db.patch(settings._id,{timezone:"America/New_York"});
  });
  const retry = await send("صرف ٥ بنزين نقدا ثم مصروف معلق ١٠ ايجار");
  if (completed) expect(retry).toEqual(receipt);
  else expect(retry.kind).toBe("blocked");
  expect(await expenses()).toHaveLength(completed ? 2 : 0);
});

test.each([
  ["صرف ٥ بنزين نقدا", "paid 5 fuel cash"],
  ["صرف ٥ بنزين نقدا", "spent 5 petrol cash"],
  ["صرف ٥ بنزين نقدا", "دفعت ٥ بنزين نقدا"],
  ["صرف ٥ بنزين نقدا", "صرفت ٥ بنزين كاش"],
  ["صرف ٥ بنزين نقدا", "دفعنا ٥ بنزين نقدا"],
  ["قبض ٢٥ على Installment 7 نقدا", "receipt 25 for Installment 7 cash"],
  ["receive 25 for Installment 7 cash", "سجل قبض ٢٥ على Installment 7 نقدا"],
])("standalone retry recovers the saved result for %s then %s", async (first, next) => {
  const { t, d, debt, review, net } = await setup();
  await debt();
  const { confirm } = await review(first);
  const saved = await confirm();
  expect(saved.kind).toBe("done");
  const ledger = () => t.run(async ctx => ({
    payments: await ctx.db.query("collectionPayments").collect(),
    bills: await ctx.db.query("expenses").collect(),
    journals: await ctx.db.query("journalEntries").collect(),
  }));
  const before = await ledger();
  expect(before.payments.length + before.bills.length).toBe(1);
  const caller = t.withIdentity({ subject: d.subject });
  const args = { orgId: d.orgId, ar: false, requestId: crypto.randomUUID(), message: next };
  expect(await caller.action(api.dealerAssistant.send, args)).toEqual(saved);
  expect(await caller.action(api.dealerAssistant.send, args)).toEqual(saved);
  expect(await ledger()).toEqual(before);
  expect(net.anthropic).toHaveLength(0);
});

test("standalone payment still requires a method, confirmation and current permission", async () => {
  const { t, roleId, review, send, expenses, net } = await setup();
  for (const bad of ["paid 5 fuel", "paid 5 fuel card", "receipt 25 cash", "paid 5 tell a joke cash"]) {
    expect((await send(bad)).kind).toBe("blocked");
  }
  const cancelled = await review("paid 5 fuel cash");
  expect((await cancelled.confirm("confirm")).kind).toBe("review");
  expect((await cancelled.confirm("cancel")).kind).toBe("cancelled");
  expect(await expenses()).toHaveLength(0);
  const current = await review("دفعت ٥ بنزين نقدا");
  expect((await current.confirm()).kind).toBe("done");
  await t.run(ctx => ctx.db.patch(roleId, { permissions: [] }));
  expect((await send("spent 5 fuel cash")).kind).toBe("blocked");
  expect(await expenses()).toHaveLength(1);
  expect(net.anthropic).toHaveLength(0);
});

test.each([false, true])("standalone review fails after a direct settlement, restored=%s", async restored => {
  const { t, d, debt, review } = await setup();
  const id = await debt();
  const { confirm } = await review("receipt 25 for Installment 7 cash");
  const { reopenLegacyReceivableDebt } = await import("./collections/receivableState");
  await t.run(async ctx => {
    // Model the legacy mirror decrease in paymentIntents without a revision bump.
    await ctx.db.patch(id, { outstandingAmount: 90, status: "PARTIALLY_PAID" });
    if (restored) await reopenLegacyReceivableDebt(ctx, {
      orgId: d.orgId, receivableId: id, amountMinor: 10000, currency: "JOD", now: Date.now(),
    });
  });
  expect((await t.run(ctx => ctx.db.get(id)))?.outstandingAmount).toBe(restored ? 100 : 90);
  expect((await confirm()).kind).toBe("blocked");
  expect(await t.run(ctx => ctx.db.query("collectionPayments").take(1))).toHaveLength(0);
});

test("a standalone retry after a currency change or expiry cannot silently pay", async () => {
  const { t, review, send, expenses } = await setup();
  const { confirm } = await review("paid 5 fuel cash");
  expect((await confirm()).kind).toBe("done");
  await t.run(async ctx => {
    const settings = (await ctx.db.query("orgSettings").first())!;
    await ctx.db.patch(settings._id, { currency: "USD" });
  });
  expect((await send("صرف ٥ بنزين نقدا")).kind).toBe("blocked");
  vi.setSystemTime(Date.now() + 610_000);
  expect((await send("صرف ٥ بنزين نقدا")).kind).toBe("review");
  expect(await expenses()).toHaveLength(1);
});

test("a translated receipt retry after debt reopening does not collect again", async () => {
  const { t, d, debt, review, send } = await setup();
  const id = await debt();
  const { confirm } = await review("receipt 25 for Installment 7 cash");
  const original = await confirm();
  expect(original.kind).toBe("done");
  const { reopenLegacyReceivableDebt } = await import("./collections/receivableState");
  await t.run(ctx => reopenLegacyReceivableDebt(ctx, {
    orgId: d.orgId, receivableId: id, amountMinor: 25000, currency: "JOD", now: Date.now(),
  }));
  expect(await send("قبض ٢٥ على Installment 7 نقدا")).toEqual(original);
  expect((await t.run(ctx => ctx.db.get(id)))?.outstandingAmount).toBe(100);
  expect(await t.run(ctx => ctx.db.query("collectionPayments").collect())).toHaveLength(1);
});
