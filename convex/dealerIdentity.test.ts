// @vitest-environment node
import { expect, test } from "vitest";
import { setup } from "../test-utils/dealerAssistantFixture";
import { api } from "./_generated/api";
import { choose } from "./domains/ai/dealerLocal";

async function identitySetup() {
  const fixture = await setup({}, [
    "create:expenses", "view:expenses", "manage:finance", "view:finance",
    "create:sales", "view:sales", "view:customers", "view:vehicles",
  ]);
  const { caller, orgId } = fixture;
  const bank = (name: string) => caller.mutation(api.bankAccounts.create, {
    orgId, name, currency:"JOD", openingBalanceMinor:0, openingBalanceDate:Date.now(),
  });
  const send = (message: string, requestId = crypto.randomUUID()) =>
    caller.action(api.dealerAssistant.send, { orgId, message, requestId, ar:/\p{Script=Arabic}/u.test(message) });
  return { ...fixture, bank, send };
}

test.each([
  "5 JOD fuel card Example Co.",
  "paid 5 fuel bank transfer Example Co.",
  "٥ دينار بنزين بطاقة Example Co.",
  "صرف ٥ بنزين حوالة Example Co。",
  "5 JOD fuel card Example Co.; paid 3 cleaning cash",
  "paid 3 cleaning cash then receive 5 for Installment 7 card Example Co.",
])("never shorten a bank account in %s", async message => {
  const { t, orgId, d, bank, send, caller, net } = await identitySetup();
  const plain = await bank("Example Co");
  const dotted = await bank("Example Co.");
  expect(dotted).not.toBe(plain);
  const debt = await caller.mutation(api.collections.createReceivable,{
    orgId, customerId:d.customerId, amount:100, dueDate:Date.now(), title:"Installment 7",
    sourceType:"INTERNAL_INSTALLMENT", creditSystemKey:"MISCELLANEOUS_INCOME", idempotencyKey:crypto.randomUUID(),
  });
  expect((await send(message)).kind).toBe("blocked");
  expect((await send("5 JOD fuel card Example Co")).kind).toBe("blocked");
  expect((await send("5 JOD fuel cash.")).kind).toBe("review");
  expect(await t.run(ctx => ctx.db.query("expenses").first())).toBeNull();
  expect(await t.run(ctx => ctx.db.query("collectionPayments").first())).toBeNull();
  expect((await t.run(ctx => ctx.db.get(debt)))?.outstandingAmount).toBe(100);
  expect(net.anthropic).toHaveLength(0);
},30000);

test("a punctuated bank cannot borrow an earlier review, receipt or reversal", async () => {
  const { t, caller, role, orgId, bank, send, net } = await identitySetup();
  const target = await bank("Example Co");
  const id = crypto.randomUUID(), alias = crypto.randomUUID();
  const message = "5 JOD fuel card Example Co";
  const first = await send(message,id);
  if (first.kind!=="review") throw Error(first.text);
  expect(await send("paid "+message,alias)).toEqual(first);
  const confirm = () => caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:first.proposalId,command:"confirm all"});
  const done = await confirm();
  expect(done.kind).toBe("done");
  const [expense] = await t.run(ctx=>ctx.db.query("expenses").collect());
  expect(expense.bankAccountId).toBe(target);
  await bank("Example Co.");
  expect((await send(message+".",id)).kind).toBe("blocked");
  expect((await send("paid "+message+".",alias)).kind).toBe("blocked");
  expect((await send(message+".")).kind).toBe("blocked");
  expect(await send(message,id)).toEqual(done);
  await caller.mutation(api.expenses.reverseExpense,{orgId,expenseId:expense._id,reason:"Correction"});
  expect(await send(message,id)).toEqual(done);
  expect((await send(message+".")).kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("expenses").collect())).toHaveLength(1);
  await t.run(ctx=>ctx.db.patch(role,{permissions:[]}));
  expect((await send(message,id)).kind).toBe("blocked");
  expect(net.anthropic).toHaveLength(0);
},30000);

test("a bank collision appearing after review stops confirmation atomically", async () => {
  const { t, caller, orgId, bank, send, net } = await identitySetup();
  await bank("Example Co");
  const reply = await send("paid 3 cleaning cash then paid 5 fuel card Example Co");
  if (reply.kind!=="review") throw Error(reply.text);
  await bank("Example Co.");
  const result = await caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:reply.proposalId,command:"confirm all"});
  expect(result.kind).toBe("blocked");
  expect(await t.run(ctx=>ctx.db.query("expenses").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("transactions").first())).toBeNull();
  expect(await t.run(ctx=>ctx.db.query("journalEntries").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
},30000);

test.each(["prepare cash quote","open cash deal","جهز عرض سعر كاش","افتح صفقة كاش"])(
  "a shortened model cannot select a different vehicle on %s or a bound retry", async start => {
    const {t, d, orgId, send, caller, net} = await identitySetup();
    await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:"Example",vin:"123456789AB012345"}));
    const message = start+" for Cust Omer price 25000 car Example.";
    const id = crypto.randomUUID();
    const original = await send(message,id);
    if (original.kind!=="review") throw Error(original.text);
    const twin = await t.run(ctx=>ctx.db.insert("vehicles",{
      orgId,make:"BYD",model:"Example.",year:2025,mileage:1200,color:"Silver",
      fuelType:"Electric",transmission:"Automatic",sellingPrice:25000,status:"AVAILABLE",
    }));
    expect((await send(message,id)).kind).toBe("blocked");
    expect((await send(message)).kind).not.toBe("review");
    expect((await send(start+" for Cust Omer car Example. price 25000")).kind).not.toBe("review");
    await expect(caller.mutation(api.dealerAssistant.confirm,{orgId,proposalId:original.proposalId,command:"confirm"})).rejects.toThrow();
    expect((await send(start+" for Cust Omer car 012345 price 25,000.")).kind).toBe("review");
    expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
    expect(await t.run(ctx=>ctx.db.query("financeApplications").first())).toBeNull();
    expect(await t.run(ctx=>ctx.db.query("vehicleCommitmentClaims").first())).toBeNull();
    for (const carId of [d.vehicleId,twin]) expect((await t.run(ctx=>ctx.db.get(carId)))?.status).toBe("AVAILABLE");
    expect(net.anthropic).toHaveLength(0);
  },30000,
);

test("punctuation siblings remain ambiguous in lender, customer and eligibility lookups", () => {
  for (const name of ["Example Co", "Omar", "Employee", "نموذج"]) {
    expect(choose([name, name+"."],name,x=>x)).toBeUndefined();
    expect(choose([name, name+"."],name+".",x=>x)).toBeUndefined();
    expect(choose([name, "Other"],name,x=>x)).toBe(name);
  }
});

test.each(["1,500","١٬٥٠٠","ألفين"])("money normalization never rewrites the model %s", async model => {
  const {t,d,send,net}=await identitySetup();
  await t.run(ctx=>ctx.db.patch(d.vehicleId,{model:model==="ألفين"?"2000":"1500"}));
  expect((await send("prepare cash quote for Cust Omer car "+model+" price 25 thousand")).kind).not.toBe("review");
  expect(await t.run(ctx=>ctx.db.query("quotes").first())).toBeNull();
  expect(net.anthropic).toHaveLength(0);
});
